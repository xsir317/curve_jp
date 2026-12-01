import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { loadContent, type ContentCatalog } from "../content/load.ts";
import type { StarterLesson } from "../domain/content.ts";
import { getDatabase } from "./database.ts";
import { gradeKanaAnswer } from "./kana-study.ts";
import { appendLearnerAttempt, appendLearnerMilestone, ensureLearnerEventLog, starterAttemptId } from "./learner-events.ts";

type DialogueLine = { reading: string; zh: string; audio: string };
type SentenceResult = DialogueLine & { text: string };
type SentencePlan = { result: SentenceResult; materialId: string; materialVersion: string; itemIds: string[] };
type StarterWord = { reading: string; meaning: string; audio?: string };
type ChineseUsageNote = { id: string; form: string; reading: string; meaning: string; hint: string };
type StarterPattern = { pattern: string; meaning: string };
type LessonInfo = { id: string; title: string; number: number };
type LessonPlan = LessonInfo & {
  content: StarterLesson;
  dialogue: SentenceResult[];
  words: StarterWord[];
  chineseUsageNotes: ChineseUsageNote[];
  patterns: StarterPattern[];
  dictation: SentencePlan;
  substitution: SentencePlan;
};

export type StarterStudyStep =
  | { kind: "listen"; audio: string[] }
  | {
    kind: "read"; dialogue: DialogueLine[]; words: StarterWord[]; patterns: StarterPattern[];
    resumeAt: "dictation" | "substitution";
  }
  | { kind: "dictation"; audio: string; incorrect: boolean }
  | ({ kind: "dictation-result" } & SentenceResult)
  | { kind: "substitution"; zh: string; incorrect: boolean }
  | ({ kind: "substitution-result" } & SentenceResult)
  | { kind: "complete"; chineseUsageNotes?: ChineseUsageNote[] };

export type StarterStudyState = {
  eligible: boolean;
  total: number;
  completed: number;
  lesson: (LessonInfo & { version: number; step: StarterStudyStep }) | null;
  nextLesson: LessonInfo | null;
};

type LessonVersion = { lessonId: string; version: number };
export type StarterStudyAction =
  | { action: "start" }
  | ({ action: "advance" | "reread" } & LessonVersion)
  | ({ action: "answer"; answer: string; responseMs?: number } & LessonVersion);

type StepKind = StarterStudyStep["kind"] | "review-dialogue";
type LessonProgress = { lesson_id: string; stage: StepKind; version: number };

const nextStage: Partial<Record<StepKind, StepKind>> = {
  listen: "read", read: "dictation", "review-dialogue": "substitution",
  "dictation-result": "substitution", "substitution-result": "complete",
};

const responseTimeColumn = "response_ms INTEGER CHECK (response_ms BETWEEN 0 AND 86400000)";

function ensureResponseTimeColumn(database: DatabaseSync) {
  const columns = database.prepare("PRAGMA table_info(starter_study_answers)");
  const hasResponseTime = () => columns.all().some(({ name }) => name === "response_ms");
  if (hasResponseTime()) return;

  database.exec("BEGIN IMMEDIATE");
  try {
    if (!hasResponseTime()) database.exec(`ALTER TABLE starter_study_answers ADD COLUMN ${responseTimeColumn}`);
    database.exec("COMMIT");
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}

function getLessonInfo({ id, title, number }: LessonInfo): LessonInfo {
  return { id, title, number };
}

function makePlans(catalog: ContentCatalog): LessonPlan[] {
  const materialById = new Map(catalog.materials.map((material) => [material.id, material]));
  const itemById = new Map(catalog.knowledgePoints.map((item) => [item.id, item]));
  const vocabularyAudio = JSON.parse(readFileSync(resolve("content", "audio", "n5", "vocabulary.json"), "utf8")) as {
    items: string[]; audio: string;
  }[];
  const audioByWord = new Map(vocabularyAudio.flatMap(({ items, audio }) => items.map((id) => [id, audio] as const)));
  const audioUrls = new Map<string, string>();

  function audioUrl(audio: string): string {
    const cached = audioUrls.get(audio);
    if (cached) return cached;
    const hash = createHash("sha256").update(readFileSync(resolve("content", audio))).digest("hex");
    const url = `/${audio}?v=${hash.slice(0, 16)}`;
    audioUrls.set(audio, url);
    return url;
  }

  function sentence(id: string): SentencePlan {
    const material = materialById.get(id);
    if (!material?.audio) throw new Error(`起步期课程缺少语音材料 ${id}`);
    const { reading, text, zh, audio, items } = material;
    const result = { reading, text, zh, audio: audioUrl(audio) };
    const revision = JSON.stringify([result.text, result.reading, result.zh, result.audio, items]);
    const materialVersion = createHash("sha256").update(revision).digest("hex");
    return { result, materialId: id, materialVersion, itemIds: items };
  }

  return catalog.starterLessons.map((lesson, index) => {
    const words: StarterWord[] = [];
    const chineseUsageNotes: ChineseUsageNote[] = [];
    const patterns: StarterPattern[] = [];
    for (const id of lesson.targets) {
      const item = itemById.get(id);
      if (item?.type === "word") {
        const audio = audioByWord.get(id);
        words.push({ reading: item.reading, meaning: item.sense, audio: audio && audioUrl(audio) });
        if (item.zh_trap && (item.zh_relation === "同形近义" || item.zh_relation === "同形异义")) {
          chineseUsageNotes.push({ id, form: item.form, reading: item.reading, meaning: item.sense, hint: item.zh_trap });
        }
      } else if (item?.type === "grammar") {
        patterns.push({ pattern: item.pattern, meaning: item.meaning });
      }
    }
    return {
      id: lesson.id, title: lesson.title, number: index + 1,
      content: lesson,
      dialogue: lesson.dialogue.map((id) => sentence(id).result), words, chineseUsageNotes, patterns,
      dictation: sentence(lesson.dictation), substitution: sentence(lesson.substitution),
    };
  });
}

function gradeSentence({ text, reading }: Pick<SentenceResult, "text" | "reading">, raw: string) {
  const compact = (value: string) => value.normalize("NFKC").replace(/[\s、。,.!?]+/gu, "");
  const answer = compact(raw);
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

export class StarterStudyError extends Error {}

export class StarterStudy {
  readonly #database: DatabaseSync;
  readonly #lessons: LessonPlan[];
  readonly #clock: () => Date;

  constructor(database: DatabaseSync, catalog: ContentCatalog, clock: () => Date = () => new Date()) {
    this.#database = database;
    this.#lessons = makePlans(catalog);
    this.#clock = clock;
    database.exec(`
      CREATE TABLE IF NOT EXISTS starter_study_progress (
        user_id TEXT NOT NULL,
        lesson_id TEXT NOT NULL,
        stage TEXT NOT NULL CHECK (stage IN (
          'listen', 'read', 'dictation', 'dictation-result', 'substitution', 'review-dialogue',
          'substitution-result', 'complete'
        )),
        version INTEGER NOT NULL,
        PRIMARY KEY (user_id, lesson_id)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS starter_study_answers (
        user_id TEXT NOT NULL,
        lesson_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('dictation', 'substitution')),
        submitted_at TEXT NOT NULL,
        correct INTEGER NOT NULL CHECK (correct IN (0, 1)),
        ${responseTimeColumn},
        PRIMARY KEY (user_id, lesson_id, version),
        FOREIGN KEY (user_id, lesson_id) REFERENCES starter_study_progress(user_id, lesson_id)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS starter_answers_by_date ON starter_study_answers(user_id, submitted_at);
    `);
    ensureResponseTimeColumn(database);
    ensureLearnerEventLog(database);
  }

  #course(user: string) {
    const records = this.#database.prepare(
      "SELECT lesson_id, stage, version FROM starter_study_progress WHERE user_id = ?",
    ).all(user) as LessonProgress[];
    const byId = new Map(records.map((record) => [record.lesson_id, record]));
    const course = this.#lessons.map((plan) => ({ plan, progress: byId.get(plan.id) }));
    const current = course.find(({ progress }) => progress && progress.stage !== "complete");
    const lastComplete = course.findLast(({ progress }) => progress?.stage === "complete");
    const next = current ? undefined : course.find(({ progress }) => !progress);
    const completed = course.filter(({ progress }) => progress?.stage === "complete").length;
    return { current: current ?? lastComplete, next, completed };
  }

  #step(user: string, plan: LessonPlan, { stage, version }: LessonProgress): StarterStudyStep {
    switch (stage) {
      case "listen":
        return { kind: stage, audio: plan.dialogue.map(({ audio }) => audio) };
      case "read":
      case "review-dialogue":
        return { kind: "read", dialogue: plan.dialogue.map(({ reading, zh, audio }) => ({ reading, zh, audio })),
          words: plan.words, patterns: plan.patterns, resumeAt: stage === "read" ? "dictation" : "substitution" };
      case "dictation":
      case "substitution": {
        const previous = this.#database.prepare(`
          SELECT correct FROM starter_study_answers WHERE user_id = ? AND lesson_id = ? AND version = ?
        `).get(user, plan.id, version - 1);
        const incorrect = previous?.correct === 0;
        return stage === "dictation"
          ? { kind: stage, audio: plan.dictation.result.audio, incorrect }
          : { kind: stage, zh: plan.substitution.result.zh, incorrect };
      }
      case "dictation-result":
        return { kind: stage, ...plan.dictation.result };
      case "substitution-result":
        return { kind: stage, ...plan.substitution.result };
      case "complete":
        return { kind: stage, chineseUsageNotes: plan.chineseUsageNotes };
    }
  }

  view(user: string, eligible: boolean): StarterStudyState {
    const total = this.#lessons.length;
    if (!eligible) return { eligible, total, completed: 0, lesson: null, nextLesson: null };
    const { current, next, completed } = this.#course(user);
    const lesson = current?.progress ? {
      ...getLessonInfo(current.plan),
      version: current.progress.version,
      step: this.#step(user, current.plan, current.progress),
    } : null;
    return { eligible, total, completed, lesson, nextLesson: next ? getLessonInfo(next.plan) : null };
  }

  currentReportTarget(user: string, lessonId: string, version: number) {
    const { current } = this.#course(user);
    const progress = current?.progress;
    if (!progress || progress.lesson_id !== lessonId || progress.version !== version) return null;

    const lesson = current.plan.content;
    switch (progress.stage) {
      case "listen":
        return { step: "listen", targetIds: lesson.dialogue };
      case "read":
      case "review-dialogue":
        return { step: "read", targetIds: [...lesson.dialogue, ...lesson.targets] };
      case "dictation":
      case "dictation-result":
        return { step: progress.stage, targetIds: [lesson.dictation] };
      case "substitution":
      case "substitution-result":
        return { step: progress.stage, targetIds: [lesson.substitution] };
      case "complete":
        return null;
    }
  }

  #transition(user: string, input: Exclude<StarterStudyAction, { action: "start" }>, plan: LessonPlan, progress: LessonProgress) {
    const { stage, version } = progress;
    if (input.action === "advance" && nextStage[stage]) return nextStage[stage];
    const answering = stage === "dictation" || stage === "substitution";
    if (input.action === "reread" && answering) return stage === "dictation" ? "read" : "review-dialogue";
    if (input.action !== "answer" || !answering) throw new StarterStudyError("请按当前课程步骤继续。");

    const { result, materialId, materialVersion, itemIds } = plan[stage];
    const correct = gradeSentence(result, input.answer);
    const occurredAt = this.#clock().toISOString();
    const responseMs = input.responseMs ?? null;
    this.#database.prepare(`
      INSERT INTO starter_study_answers (user_id, lesson_id, version, kind, submitted_at, correct, response_ms)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(user, plan.id, version, stage, occurredAt, Number(correct), responseMs);
    appendLearnerAttempt(this.#database, {
      userId: user, source: "starter", attemptId: starterAttemptId(plan.id, version), occurredAt, responseMs, correct,
      sentence: { strength: "weak", lessonId: plan.id, stage, materialId, materialVersion, itemIds },
    });
    return correct ? `${stage}-result` as const : stage;
  }

  act(user: string, eligible: boolean, input: StarterStudyAction): StarterStudyState {
    if (!eligible) throw new StarterStudyError("通过平假名出口测试后可以学习起步课程。");
    this.#database.exec("BEGIN IMMEDIATE");
    try {
      const { current, next } = this.#course(user);
      if (input.action === "start") {
        if (next) this.#database.prepare(`
          INSERT INTO starter_study_progress (user_id, lesson_id, stage, version) VALUES (?, ?, 'listen', 0)
        `).run(user, next.plan.id);
      } else {
        const progress = current?.progress;
        if (!progress || progress.lesson_id !== input.lessonId || progress.version !== input.version) {
          throw new StarterStudyError("课程步骤已更新，请重新载入后继续。");
        }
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
  return starter ??= new StarterStudy(getDatabase(), loadContent());
}
