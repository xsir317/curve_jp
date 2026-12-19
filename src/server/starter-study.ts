import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { loadContent, type ContentCatalog } from "../content/load.ts";
import { contentAudioFile } from "../content/n5-mounted-content.ts";
import { resolveContentScope, studyContentForScope } from "../content/release-scope.ts";
import { starterSubstitutionCues } from "../content/starter-substitution-cues.ts";
import type { StarterLesson } from "../domain/content.ts";
import { EventSchema } from "../domain/learner.ts";
import type {
  ChineseUsageNote, LessonInfo, SentenceResult, StarterDialogueLine, StarterPattern, StarterStudyAction, StarterStudyState, StarterStudyStep,
  StarterWord,
} from "../domain/study.ts";
import { RateLimitError } from "./access-limits.ts";
import { audioAssetId } from "./audio-asset.ts";
import { getDatabase } from "./database.ts";
import { gradeKanaAnswer } from "./kana-study.ts";
import { appendLearnerAttempt, appendLearnerMilestone, appendStarterEvidenceEvent, readLearnerEvidence,
  readLearnerMilestoneTargets, starterAttemptId } from "./learner-events.ts";
import { studyDay } from "./learning-activity.ts";
import { isMastered, replayMastery } from "./mastery.ts";
import { replayDeclarations } from "./starter-mastery.ts";

const starterLessonsPerDay = 5;

type SentencePlan = { result: SentenceResult; materialId: string; materialVersion: string; itemIds: string[] };
type WordPlan = StarterWord & { id: string; prompt: string; text: string; contentVersion: string };
type LookupWord = { id: string; text: string; reading: string; meaning: string; taughtIn: string };
type DialoguePlan = SentenceResult & { lookups: LookupWord[] };
type SubstitutionCue = Pick<Extract<StarterStudyStep, { kind: "substitution" }>, "sourceSentence" | "patternHint">;
type LessonPlan = LessonInfo & {
  content: StarterLesson;
  dialogue: DialoguePlan[];
  words: StarterWord[];
  wordPractice: WordPlan[];
  chineseUsageNotes: ChineseUsageNote[];
  patterns: StarterPattern[];
  dictation: SentencePlan;
  substitution: SentencePlan;
  substitutionCue?: SubstitutionCue;
};

type StepKind = Exclude<StarterStudyStep["kind"], "word" | "word-result"> | "review-dialogue";
type WordPhase = "read" | "word" | "word-result";
type LessonProgress = {
  lesson_id: string; stage: StepKind; version: number;
  word_id: string | null; word_phase: WordPhase | null; word_incorrect: number | null;
};

const nextStage: Partial<Record<StepKind, StepKind>> = {
  listen: "read", read: "dictation", "review-dialogue": "substitution",
  "dictation-result": "substitution", "substitution-result": "complete",
};

const lookupContext = (lessonId: string) => `starter-lookup:${lessonId}`;
const substitutionRevealId = (lessonId: string, version: number) => `reveal:${starterAttemptId(lessonId, version)}`;

function knownWordParts(line: DialoguePlan, lookups: LookupWord[]): StarterDialogueLine["parts"] {
  const matches = lookups.flatMap(({ id, text, reading }) => {
    const writtenPosition = line.text.indexOf(text);
    if (text === reading || writtenPosition < 0 || writtenPosition !== line.text.lastIndexOf(text) ||
        !gradeSentence(line, line.text.replace(text, reading))) return [];
    const position = line.reading.indexOf(reading);
    return position >= 0 && position === line.reading.lastIndexOf(reading) ? [{ id, position, reading }] : [];
  }).sort((a, b) => a.position - b.position);
  if (!matches.length) return undefined;
  const parts: NonNullable<StarterDialogueLine["parts"]> = [];
  let end = 0;
  for (const { id, position, reading } of matches) {
    if (position < end) continue;
    if (position > end) parts.push(line.reading.slice(end, position));
    parts.push({ itemId: id });
    end = position + reading.length;
  }
  if (end < line.reading.length) parts.push(line.reading.slice(end));
  return parts;
}

function getLessonInfo({ id, title, number, optional }: LessonInfo): LessonInfo {
  return { id, title, number, ...(optional && { optional }) };
}

export function createStarterAudioLookup() {
  const urls = new Map<string, string>();
  return (audio: string) => {
    const cached = urls.get(audio);
    if (cached) return cached;
    const path = contentAudioFile(audio);
    if (!path) throw new Error(`起步期课程缺少录音文件 ${audio}`);
    const hash = createHash("sha256").update(readFileSync(path)).digest("hex");
    const url = `/${audio}?v=${hash.slice(0, 16)}`;
    urls.set(audio, url);
    return url;
  };
}

function resolveSubstitutionCue(lesson: StarterLesson, dialogue: DialoguePlan[], answer: SentenceResult): SubstitutionCue | undefined {
  const cue = starterSubstitutionCues[lesson.substitution];
  if (!cue) return;
  if ("hint" in cue) return { patternHint: cue.hint };

  const [material, index = 0, skipClauses = 0] = cue;
  const line = dialogue[lesson.dialogue.indexOf(material)];
  if (!line) return;
  const sentences = (value: string) => value.match(/[^。！？!?]+[。！？!?]*/gu)?.map((part) => part.trim());
  const written = sentences(line.text);
  const spoken = sentences(line.reading);
  if (written?.length !== spoken?.length) return;
  const text = written?.[index]?.split("、").slice(skipClauses).join("、").trim();
  const reading = spoken?.[index]?.split("、").slice(skipClauses).join("、").trim();
  if (!text || !reading) return;
  const accepted = [answer, ...(lesson.substitutionPractice?.accepted ?? [])];
  if (accepted.some((target) => gradeSentence(target, text) || gradeSentence(target, reading))) return;
  return { sourceSentence: { text, reading } };
}

function makePlans(catalog: ContentCatalog): LessonPlan[] {
  const materialById = new Map(catalog.materials.map((material) => [material.id, material]));
  const itemById = new Map(catalog.knowledgePoints.map((item) => [item.id, item]));
  const audioByWord = new Map(catalog.vocabularyAudio.flatMap(({ items, audio }) => items.map((id) => [id, audio] as const)));
  const audioUrl = createStarterAudioLookup();
  const taughtWords = new Map<string, LookupWord>();

  function sentence(id: string, practice?: StarterLesson["substitutionPractice"]): SentencePlan {
    const material = materialById.get(id);
    if (!material?.audio) throw new Error(`起步期课程缺少语音材料 ${id}`);
    const { reading, text, zh, audio, items } = material;
    const result = { reading, text, zh, audio: audioUrl(audio) };
    const revision = JSON.stringify([result.text, result.reading, result.zh, result.audio, items, ...(practice ? [practice] : [])]);
    const materialVersion = createHash("sha256").update(revision).digest("hex");
    return { result, materialId: id, materialVersion, itemIds: items };
  }

  return catalog.starterLessons.map((lesson, index) => {
    const words: StarterWord[] = [];
    const wordPractice: WordPlan[] = [];
    const chineseUsageNotes: ChineseUsageNote[] = [];
    const patterns: StarterPattern[] = [];
    const dialogue = lesson.dialogue.map((id) => {
      const { result, itemIds } = sentence(id);
      return { ...result, lookups: itemIds.flatMap((itemId) => {
        const prior = taughtWords.get(itemId);
        return prior ? [prior] : [];
      }) };
    });
    for (const id of lesson.targets) {
      const item = itemById.get(id);
      if (item?.type === "word") {
        const audio = audioByWord.get(id);
        const word = { reading: item.reading, meaning: item.sense, audio: audio && audioUrl(audio),
          ...(item.alternate_readings?.length ? { alternateReadings: item.alternate_readings } : {}) };
        words.push(word);
        if (!taughtWords.has(id)) {
          const prompt = lesson.readingPrompts?.[id] ?? item.sense;
          const text = item.form;
          const contentVersion = createHash("sha256").update(JSON.stringify([prompt, text, word.reading, ...(word.alternateReadings ?? [])])).digest("hex");
          wordPractice.push({ ...word, id, prompt, text, contentVersion });
          taughtWords.set(id, { id, text, reading: word.reading, meaning: word.meaning, taughtIn: lesson.id });
        }
        if (item.zh_trap && (item.zh_relation === "同形近义" || item.zh_relation === "同形异义")) {
          chineseUsageNotes.push({ id, form: item.form, reading: item.reading, meaning: item.sense, hint: item.zh_trap });
        }
      } else if (item?.type === "grammar") {
        patterns.push({ pattern: item.pattern, meaning: item.meaning });
      }
    }
    const substitution = sentence(lesson.substitution, lesson.substitutionPractice);
    return {
      id: lesson.id, title: lesson.title, number: index + 1, optional: lesson.optional,
      content: lesson,
      dialogue, words, wordPractice, chineseUsageNotes, patterns,
      dictation: sentence(lesson.dictation), substitution,
      substitutionCue: resolveSubstitutionCue(lesson, dialogue, substitution.result),
    };
  });
}

export function gradeSentence(
  { text, reading }: Pick<SentenceResult, "text" | "reading">,
  raw: string,
  ignoreDictationPunctuation = false,
) {
  // Apostrophes in n'ya and hyphens in ko-hi- carry sound in romaji.
  const punctuation = ignoreDictationPunctuation
    ? /(?!(?<=n)['‘’](?=[aiueoyn])|(?<=[a-z])-)\p{P}/giu
    : /[、。,.!?]+/gu;
  const compact = (value: string) => value.normalize("NFKC").replace(/\s+/gu, "").replace(punctuation, "");
  const answer = compact(raw);
  if (ignoreDictationPunctuation && !/\P{P}/u.test(answer)) return false;
  const written = compact(text);
  const kana = compact(reading);
  if (answer === written || gradeKanaAnswer(kana, answer, false)) return true;

  const parts = written.split(/(\p{Script=Han}+)/u)
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"));
  if (parts.length === 1) return false;
  const readingPattern = (group: string) => new RegExp(`^${parts.map((part, index) => index % 2 ? group : part).join("")}$`, "u");
  const readings = kana.match(readingPattern("([ぁ-ゖー]+)"));
  const shortest = kana.match(readingPattern("([ぁ-ゖー]+?)"));
  // Only accept partial conversion when the kana anchors give each kanji group one reading.
  if (!readings || readings.some((part, index) => part !== shortest?.[index])) return false;

  const mixed = parts.map((part, index) => index % 2 ? `(?:${part}|${readings[(index + 1) / 2]})` : part);
  return new RegExp(`^${mixed.join("")}$`, "u").test(answer);
}

function getWordPractice(plan: LessonPlan, progress: LessonProgress) {
  if (!progress.word_phase || (progress.stage !== "read" && progress.stage !== "listen")) return undefined;
  const index = plan.wordPractice.findIndex(({ id }) => id === progress.word_id);
  if (index < 0) return undefined;
  return { phase: progress.word_phase, word: plan.wordPractice[index], next: plan.wordPractice[index + 1] };
}

export class StarterStudyError extends Error {}

export class StarterStudy {
  readonly #database: DatabaseSync;
  readonly #lessons: LessonPlan[];
  readonly #coreTotal: number;
  readonly #clock: () => Date;

  constructor(database: DatabaseSync, catalog: ContentCatalog, clock: () => Date = () => new Date()) {
    this.#database = database;
    this.#lessons = makePlans(catalog);
    this.#coreTotal = this.#lessons.filter(({ optional }) => !optional).length;
    this.#clock = clock;
  }

  #course(user: string) {
    const records = this.#database.prepare(`
      SELECT p.lesson_id, p.stage, p.version, w.word_id, w.phase AS word_phase, w.incorrect AS word_incorrect
      FROM starter_study_progress AS p
      LEFT JOIN starter_word_checkpoints AS w ON w.user_id = p.user_id AND w.lesson_id = p.lesson_id AND w.version = p.version
      WHERE p.user_id = ?
    `).all(user) as LessonProgress[];
    const byId = new Map(records.map((record) => [record.lesson_id, record]));
    const milestones = readLearnerMilestoneTargets(this.#database, user, "starter_completed");
    const course = this.#lessons.map((plan) => ({ plan, progress: byId.get(plan.id), completed: milestones.has(plan.id) }));
    const unfinishedCore = course.filter(({ plan, completed }) => !plan.optional && !completed);
    const extensions = unfinishedCore.length === 0 ? course.filter(({ plan }) => plan.optional) : [];
    const unfinishedOptional = extensions.filter(({ completed }) => !completed);
    const current = [...unfinishedCore, ...unfinishedOptional].find(({ progress }) => progress && progress.stage !== "complete");
    const lastComplete = course.findLast(({ plan, progress, completed }) =>
      (!plan.optional || extensions.length > 0) && completed && progress?.stage === "complete");
    return {
      current: current ?? lastComplete,
      course,
      next: current ? undefined : unfinishedCore[0],
      completed: this.#coreTotal - unfinishedCore.length,
      optional: extensions.length ? {
        total: extensions.length, completed: extensions.length - unfinishedOptional.length,
        next: current ? undefined : unfinishedOptional[0],
      } : undefined,
    };
  }

  #step(user: string, plan: LessonPlan, progress: LessonProgress): StarterStudyStep {
    const { stage, version } = progress;
    const practice = getWordPractice(plan, progress);
    switch (stage) {
      case "listen":
        return { kind: stage, audio: plan.dialogue.map(({ audio }) => audio) };
      case "read":
      case "review-dialogue":
        if (practice?.phase === "word") {
          return { kind: "word", prompt: practice.word.prompt, incorrect: progress.word_incorrect === 1 };
        }
        if (practice?.phase === "word-result") {
          const { text, reading, meaning, audio, alternateReadings } = practice.word;
          return { kind: "word-result", text, reading, meaning, audio, next: practice.next ? "word" : "dictation",
            ...(alternateReadings?.length ? { alternateReadings } : {}) };
        }
        return { kind: "read", ...this.#reading(user, plan),
          words: plan.words, patterns: plan.patterns, resumeAt: stage === "review-dialogue" ? "substitution" : practice ? "word" : "dictation" };
      case "dictation":
      case "substitution": {
        const previous = this.#database.prepare(`
          SELECT correct FROM starter_study_answers WHERE user_id = ? AND lesson_id = ? AND version = ?
        `).get(user, plan.id, version - 1);
        const incorrect = previous?.correct === 0;
        return stage === "dictation"
          ? { kind: stage, audio: plan.dictation.result.audio, incorrect }
          : { kind: stage, zh: plan.content.substitutionPractice?.prompt ?? plan.substitution.result.zh, incorrect, ...plan.substitutionCue };
      }
      case "dictation-result":
        return { kind: stage, ...plan.dictation.result };
      case "substitution-result": {
        const revealed = this.#database.prepare(`
          SELECT 1 FROM learner_event_log_v2 WHERE user_id = ? AND kind = 'attempt' AND source = 'starter' AND target_id = ?
        `).get(user, substitutionRevealId(plan.id, version - 1));
        return { kind: stage, ...plan.substitution.result, ...(revealed && { revealed: true as const }) };
      }
      case "complete":
        return { kind: stage, chineseUsageNotes: plan.chineseUsageNotes,
          ...(plan.content.notes?.length && { lessonNotes: plan.content.notes }) };
    }
  }

  #reading(user: string, plan: LessonPlan): Pick<Extract<StarterStudyStep, { kind: "read" }>, "dialogue" | "showLookupNotice"> {
    if (!plan.dialogue.some(({ lookups }) => lookups.length)) {
      return { dialogue: plan.dialogue.map(({ reading, zh, audio }) => ({ reading, zh, audio })) };
    }
    const completed = readLearnerMilestoneTargets(this.#database, user, "starter_completed");
    const events = readLearnerEvidence(this.#database, user);
    const hints = events.filter((event) => "outcome" in event && event.outcome === "hint" &&
      event.context?.startsWith("starter-lookup:"));
    const revealed = new Set(hints.flatMap((event) => "context" in event && event.context === lookupContext(plan.id) ? [event.item] : []));
    const now = this.#clock();
    const available = new Set(plan.dialogue.flatMap(({ lookups }) => lookups.filter(({ taughtIn }) => completed.has(taughtIn)).map(({ id }) => id)));
    const wordEvents = events.filter((event) => "item" in event && available.has(event.item));
    const declarations = replayDeclarations(wordEvents, user, now);
    const mastered = new Set(replayMastery(wordEvents, user, now).filter(({ dim }) => dim === "读音")
      .filter(isMastered).map(({ item }) => item));
    const dialogue = plan.dialogue.map((line): StarterDialogueLine => {
      const { reading, zh, audio } = line;
      const candidates = line.lookups.filter(({ taughtIn }) => completed.has(taughtIn));
      if (!candidates.length) return { reading, zh, audio };
      const lookups = candidates.map(({ id, text, reading, meaning }) => {
        const declaredUntil = declarations.get(id)?.due;
        return { id, text, readingMastered: mastered.has(id),
          ...(revealed.has(id) && { details: { reading, meaning, ...(declaredUntil && { declaredUntil }) } }) };
      });
      const parts = knownWordParts(line, candidates);
      return { reading, zh, audio, lookups, ...(parts && { parts }) };
    });
    return { dialogue, showLookupNotice: !hints.length && dialogue.some(({ lookups }) => lookups?.length) };
  }

  view(user: string, eligible: boolean): StarterStudyState {
    const total = this.#coreTotal;
    if (!eligible) return { eligible, total, completed: 0, lesson: null, nextLesson: null };
    const { current, next, completed, optional } = this.#course(user);
    const lesson = current?.progress ? {
      ...getLessonInfo(current.plan),
      version: current.progress.version,
      step: this.#step(user, current.plan, current.progress),
    } : null;
    return {
      eligible, total, completed, lesson, nextLesson: next ? getLessonInfo(next.plan) : null,
      ...(optional && { optional: {
        total: optional.total, completed: optional.completed, nextLesson: optional.next ? getLessonInfo(optional.next.plan) : null,
      } }),
    };
  }

  canPlayCourseAudio(user: string, asset: string): boolean {
    const { course, current } = this.#course(user);
    const matches = ({ audio }: { audio?: string }) => audio !== undefined && audioAssetId(audio) === asset;
    return course.some(({ plan, progress, completed }) => {
      if (!completed && plan !== current?.plan) return false;
      if (plan.dialogue.some(matches)) return true;
      if ((completed || progress?.stage !== "listen") && plan.words.some(matches)) return true;
      return (completed || progress?.stage === "substitution-result") && matches(plan.substitution.result);
    });
  }

  currentReportTarget(user: string, lessonId: string, version: number) {
    const { current } = this.#course(user);
    const progress = current?.progress;
    if (!progress || progress.lesson_id !== lessonId || progress.version !== version || progress.stage === "complete") return null;

    const { plan } = current;
    const lesson = plan.content;
    const practice = getWordPractice(plan, progress);
    const step = this.#step(user, plan, progress);
    const dictation = step.kind === "dictation" || step.kind === "dictation-result";
    const substitution = step.kind === "substitution" || step.kind === "substitution-result";
    const word = step.kind === "word" || step.kind === "word-result" ? practice?.word : undefined;
    const prompt = dictation ? "键入听到的句子" : substitution ? lesson.substitutionPractice?.prompt ?? plan.substitution.result.zh : word?.prompt;
    const revealed = step.kind === "substitution-result" && step.revealed === true;
    const correct = revealed ? undefined : step.kind.endsWith("-result") ? true : "incorrect" in step && step.incorrect ? false : undefined;
    const details = { acceptsInput: !revealed && (dictation || substitution || Boolean(word)), context: {
      step, prompt, correct,
      contentVersion: createHash("sha256").update(JSON.stringify(plan)).digest("hex"),
      materialVersion: dictation ? plan.dictation.materialVersion : substitution ? plan.substitution.materialVersion : word?.contentVersion,
    } };
    if (progress.stage === "read" && practice && practice.phase !== "read") {
      return { ...details, step: practice.phase, targetIds: [practice.word.id] };
    }
    switch (progress.stage) {
      case "listen":
        return { ...details, step: "listen", targetIds: lesson.dialogue };
      case "read":
      case "review-dialogue":
        return { ...details, step: "read", targetIds: [...lesson.dialogue, ...lesson.targets] };
      case "dictation":
      case "dictation-result":
        return { ...details, step: progress.stage, targetIds: [lesson.dictation] };
      case "substitution":
      case "substitution-result":
        return { ...details, step: progress.stage, targetIds: [lesson.substitution] };
    }
  }

  #saveWordCheckpoint(user: string, lesson: string, version: number, word: string, phase: WordPhase, incorrect = false) {
    this.#database.prepare(`
      INSERT INTO starter_word_checkpoints (user_id, lesson_id, version, word_id, phase, incorrect)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (user_id, lesson_id) DO UPDATE SET
        version = excluded.version, word_id = excluded.word_id, phase = excluded.phase, incorrect = excluded.incorrect
    `).run(user, lesson, version, word, phase, Number(incorrect));
  }

  #transition(user: string, input: Exclude<StarterStudyAction, { action: "start" | "start-optional" }>, plan: LessonPlan, progress: LessonProgress) {
    const { stage, version } = progress;
    const practice = getWordPractice(plan, progress);
    if (practice && stage === "listen" && input.action === "advance") {
      this.#saveWordCheckpoint(user, plan.id, version + 1, practice.word.id, "read");
      return "read";
    }
    if (practice && stage === "read") return this.#transitionWord(user, input, plan.id, version, practice);

    if (input.action === "advance" && nextStage[stage]) return nextStage[stage];
    const answering = stage === "dictation" || stage === "substitution";
    if (input.action === "reread" && answering) return stage === "dictation" ? "read" : "review-dialogue";
    if (input.action === "reveal" && stage === "substitution") {
      const { materialId, materialVersion, itemIds } = plan.substitution;
      appendLearnerAttempt(this.#database, {
        userId: user, source: "starter", attemptId: substitutionRevealId(plan.id, version),
        occurredAt: this.#clock().toISOString(), responseMs: null, correct: null,
        sentence: { strength: "weak", lessonId: plan.id, stage, materialId, materialVersion, itemIds },
      });
      return "substitution-result";
    }
    if (input.action !== "answer" || !answering) throw new StarterStudyError("请按当前课程步骤继续。");

    const { result, materialId, materialVersion, itemIds } = plan[stage];
    const alternatives = stage === "substitution" ? plan.content.substitutionPractice?.accepted : undefined;
    const correct = gradeSentence(result, input.answer, stage === "dictation") ||
      (alternatives?.some((answer) => gradeSentence(answer, input.answer)) ?? false);
    const occurredAt = this.#clock().toISOString();
    const responseMs = input.responseMs ?? null;
    this.#database.prepare(`
      INSERT INTO starter_study_answers (user_id, lesson_id, version, kind, submitted_at, correct, response_ms)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(user, plan.id, version, stage, occurredAt, Number(correct), responseMs);
    appendLearnerAttempt(this.#database, {
      userId: user, source: "starter", attemptId: starterAttemptId(plan.id, version), occurredAt, responseMs, correct,
      submission: { kind: "typed", value: input.answer },
      sentence: { strength: "weak", lessonId: plan.id, stage, materialId, materialVersion, itemIds },
    });
    return correct ? `${stage}-result` as const : stage;
  }

  #transitionWord(user: string, input: Exclude<StarterStudyAction, { action: "start" | "start-optional" }>, lesson: string, version: number,
    { phase, word, next }: NonNullable<ReturnType<typeof getWordPractice>>): StepKind {
    if (phase === "read" && input.action === "advance") {
      this.#saveWordCheckpoint(user, lesson, version + 1, word.id, "word");
      return "read";
    }
    if (phase === "word" && input.action === "reread") {
      this.#saveWordCheckpoint(user, lesson, version + 1, word.id, "read");
      return "read";
    }
    if (phase === "word-result" && input.action === "advance") {
      if (next) {
        this.#saveWordCheckpoint(user, lesson, version + 1, next.id, "word");
        return "read";
      }
      this.#database.prepare("DELETE FROM starter_word_checkpoints WHERE user_id = ? AND lesson_id = ?").run(user, lesson);
      return "dictation";
    }
    if (phase !== "word" || input.action !== "answer") throw new StarterStudyError("请按当前课程步骤继续。");

    const correct = [word.reading, ...(word.alternateReadings ?? [])].some((reading) => gradeKanaAnswer(reading, input.answer, false));
    const occurredAt = this.#clock().toISOString();
    appendLearnerAttempt(this.#database, {
      userId: user, source: "starter", starterLessonId: lesson, attemptId: `word:${starterAttemptId(lesson, version)}`,
      occurredAt, responseMs: input.responseMs ?? null, correct, contentVersion: word.contentVersion,
      submission: { kind: "typed", value: input.answer },
      evidence: EventSchema.parse({
        user, item: word.id, dim: "读音", outcome: correct ? "pass" : "fail", evidence: "strong", modality: "typed",
        ts: occurredAt, response_ms: input.responseMs,
      }),
    });
    this.#saveWordCheckpoint(user, lesson, version + 1, word.id, correct ? "word-result" : "word", !correct);
    return "read";
  }

  #checkDailyLessonLimit(user: string) {
    const now = this.#clock();
    const start = new Date(`${studyDay(now)}T00:00:00+08:00`);
    const end = new Date(start);
    end.setUTCDate(end.getUTCDate() + 1);
    const { completed } = this.#database.prepare(`
      SELECT count(*) AS completed FROM learner_event_log_v2
      WHERE user_id = ? AND kind = 'starter_completed' AND source = 'starter'
        AND occurred_at >= ? AND occurred_at < ?
    `).get(user, start.toISOString(), end.toISOString()) as { completed: number };
    if (completed >= starterLessonsPerDay) {
      const retryAfter = Math.ceil((end.getTime() - now.getTime()) / 1000);
      throw new RateLimitError("今天的起步课已达上限，明天可以开始新课。", retryAfter);
    }
  }

  act(user: string, eligible: boolean, input: StarterStudyAction): StarterStudyState {
    if (!eligible) throw new StarterStudyError("完成平假名学习后可以学习起步课程。");
    this.#database.exec("BEGIN IMMEDIATE");
    try {
      const course = this.#course(user);
      const { current } = course;
      if (input.action === "start" || input.action === "start-optional") {
        if (input.action === "start-optional" && !course.optional) {
          throw new StarterStudyError("核心起步课完成后开放选修练习。");
        }
        const next = input.action === "start" ? course.next : course.optional?.next;
        if (next) {
          this.#checkDailyLessonLimit(user);
          const { version } = this.#database.prepare(`
            INSERT INTO starter_study_progress (user_id, lesson_id, stage, version) VALUES (?, ?, 'listen', 0)
            ON CONFLICT (user_id, lesson_id) DO UPDATE SET stage = 'listen', version = starter_study_progress.version + 1
            RETURNING version
          `).get(user, next.plan.id) as { version: number };
          const firstWord = next.plan.wordPractice[0];
          if (firstWord) this.#saveWordCheckpoint(user, next.plan.id, version, firstWord.id, "read");
        }
      } else {
        const progress = current?.progress;
        if (!progress || progress.lesson_id !== input.lessonId || progress.version !== input.version) {
          throw new StarterStudyError("课程步骤已更新，请重新载入后继续。");
        }
        if (input.action === "lookup") {
          const step = this.#step(user, current.plan, progress);
          const word = step.kind === "read" && step.dialogue.flatMap(({ lookups }) => lookups ?? []).find(({ id }) => id === input.itemId);
          if (!word) throw new StarterStudyError("这段对话没有可查看的已学词语。");
          if (!word.details) {
            const context = lookupContext(current.plan.id);
            const dim = /\p{Script=Han}/u.test(word.text) ? "读音" : "产出";
            appendStarterEvidenceEvent(this.#database, `${context}:${word.id}`, {
              user, item: word.id, dim, outcome: "hint", evidence: "strong", modality: "typed", context,
              ts: this.#clock().toISOString(),
            }, current.plan.id);
          }
        } else {
          const stage = this.#transition(user, input, current.plan, progress);
          this.#database.prepare(`
            UPDATE starter_study_progress SET stage = ?, version = version + 1 WHERE user_id = ? AND lesson_id = ?
          `).run(stage, user, current.plan.id);
          if (stage === "complete") {
            appendLearnerMilestone(this.#database, {
              userId: user, kind: "starter_completed", targetId: current.plan.id, occurredAt: this.#clock().toISOString(),
            });
          }
        }
      }
      const state = this.view(user, eligible);
      this.#database.exec("COMMIT");
      return state;
    } catch (error) {
      this.#database.exec("ROLLBACK");
      throw error;
    }
  }
}

let starter: StarterStudy | undefined;

export function getStarterStudy() {
  return starter ??= new StarterStudy(getDatabase(), studyContentForScope(loadContent(), resolveContentScope()));
}
