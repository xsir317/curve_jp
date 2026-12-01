import { randomInt, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { KanaReadingFocus, SokuonFocus, StudyFeedback } from "../app/study-types.ts";
import { type ContentCatalog, loadContent } from "../content/load.ts";
import { isLegacyKanaAudioFilename, legacyKanaAudioPath, releasedKanaAudioPath, trialContentEnabled, unversionedKanaAudioPath } from "../content/release-scope.ts";
import type { KanaDiscrimination, KnowledgePoint } from "../domain/content.ts";
import { EventSchema, type LearnerEvent } from "../domain/learner.ts";
import { getDatabase } from "./database.ts";
import { gradeKanaAnswer, isKanaMastered, planKanaDay, replayKanaEvents, type KanaDailyPlan, type KanaMastery } from "./kana-study.ts";
import { appendLearnerAttempt, appendLearnerMilestone, ensureLearnerEventLog, readLearnerEvidence } from "./learner-events.ts";
import { ensureLearningActivitySchema, readLearningActivity, readTodayLearningActivity, studyDay } from "./learning-activity.ts";
import { buildN5Progress } from "./n5-progress.ts";

type Kana = Extract<KnowledgePoint, { type: "kana" }>;
type Mode = "daily" | "exit";
type Kind = "learn" | "read" | "listen" | "contrast" | "word" | "exit";
type Step = {
  id: string;
  kind: Kind;
  kana: string;
  item?: string;
  asset?: string;
  trialAsset?: string;
  options?: string[];
  sokuonPair?: string;
  due?: boolean;
  retry?: boolean;
};
type Session = {
  id: string;
  day: string;
  mode: Mode;
  steps: Step[];
  cursor: number;
};
type SessionRow = Omit<Session, "steps"> & { steps_json: string };
type KanaParticleNote = Pick<KanaReadingFocus, "particleReading" | "role" | "word" | "reminder"> & {
  exampleId: string;
  exampleReading: string;
};

const kanaParticleNotes: ReadonlyMap<string, KanaParticleNote> = new Map([
  ["は", {
    particleReading: "wa",
    role: "助词「は」提示话题，相当于「说到……」。",
    word: { kana: "はな", romaji: "hana", meaning: "花" },
    exampleId: "s.n5.w.001",
    exampleReading: "watashi wa gakusei desu",
    reminder: "「こんにちは」「こんばんは」结尾的「は」也读 wa。",
  }],
  ["へ", {
    particleReading: "e",
    role: "助词「へ」表示移动的方向，相当于「朝……」。",
    word: { kana: "へや", romaji: "heya", meaning: "房间" },
    exampleId: "s.n5.w.005",
    exampleReading: "tomodachi to gakkou e ikimasu",
  }],
]);

const sokuonConcept = "c.促音";
const practicePairSeconds = 24;
const exitQuestionCount = 20;
const exitPassCount = 18;
const sokuonMeanings: ReadonlyMap<string, readonly [string, string]> = new Map([
  ["kd.gemination.01", ["坡道", "作家"]],
  ["kd.gemination.02", ["声音", "丈夫"]],
  ["kd.gemination.03", ["前面", "刚才"]],
  ["kd.gemination.04", ["穿上（着る的て形）", "邮票"]],
  ["kd.gemination.05", ["鱿鱼", "一家人"]],
]);

function canUseContrast({ options }: KanaDiscrimination, available: ReadonlySet<string>) {
  return options.every(({ kana, audio }) => audio && [...kana].every((char) => char === "っ" || available.has(char)));
}

function audioUrl(step: Step) {
  return step.asset ? `/api/study/audio/${step.id}` : undefined;
}

function kanaStepAudio(trialPath: string | undefined): Pick<Step, "asset" | "trialAsset"> {
  if (!trialPath) return {};
  const asset = legacyKanaAudioPath(trialPath);
  const trialAsset = unversionedKanaAudioPath(trialPath);
  return asset === trialAsset ? { asset } : { asset, trialAsset };
}

export class StudyError extends Error {}

export class LearningCycle {
  readonly #database: DatabaseSync;
  readonly #catalog: ContentCatalog;
  readonly #clock: () => Date;
  readonly #hiragana: Kana[];
  readonly #byId: Map<string, Kana>;
  readonly #contrastAudioByLegacyPath: ReadonlyMap<string, string>;

  constructor(database: DatabaseSync, catalog: ContentCatalog, clock: () => Date = () => new Date()) {
    this.#database = database;
    this.#catalog = catalog;
    this.#clock = clock;
    this.#hiragana = catalog.knowledgePoints.filter((item) => item.type === "kana")
      .filter(({ form }) => /^[ぁ-ゖ]$/u.test(form));
    this.#byId = new Map(this.#hiragana.map((item) => [item.id, item]));
    const contrastOptions = catalog.kanaDiscrimination.flatMap(({ options }) => options);
    this.#contrastAudioByLegacyPath = new Map(contrastOptions
      .flatMap(({ audio }) => audio ? [[legacyKanaAudioPath(audio), audio] as const] : []));
    this.#database.exec(`
      CREATE TABLE IF NOT EXISTS learning_sessions (
        id TEXT PRIMARY KEY, user_id TEXT NOT NULL, day TEXT NOT NULL,
        mode TEXT NOT NULL CHECK (mode IN ('daily', 'exit')),
        steps_json TEXT NOT NULL, cursor INTEGER NOT NULL DEFAULT 0,
        step_count INTEGER NOT NULL, exit_passed INTEGER NOT NULL DEFAULT 0
      );
      DROP INDEX IF EXISTS learning_one_daily_session;
      CREATE INDEX IF NOT EXISTS learning_user_sessions ON learning_sessions(user_id, day);
      CREATE TABLE IF NOT EXISTS learning_answers (
        seq INTEGER PRIMARY KEY, user_id TEXT NOT NULL,
        session_id TEXT NOT NULL REFERENCES learning_sessions(id), question_id TEXT NOT NULL,
        evidence_json TEXT, feedback_json TEXT, response_ms INTEGER NOT NULL,
        review_due INTEGER NOT NULL DEFAULT 0, submitted_at TEXT, UNIQUE (user_id, question_id)
      );
    `);
    ensureLearningActivitySchema(this.#database);
    ensureLearnerEventLog(this.#database);
  }

  #runTransaction<T>(operation: () => T): T {
    this.#database.exec("BEGIN IMMEDIATE");
    try {
      const result = operation();
      this.#database.exec("COMMIT");
      return result;
    } catch (error) {
      this.#database.exec("ROLLBACK");
      throw error;
    }
  }

  #session(user: string, day: string): Session | null {
    const row = this.#database.prepare(`
      SELECT id, day, mode, steps_json, cursor FROM learning_sessions
      WHERE user_id = ? AND (cursor < step_count OR day = ?)
      ORDER BY (cursor < step_count) DESC, rowid DESC LIMIT 1
    `).get(user, day) as SessionRow | undefined;
    return row ? { id: row.id, day: row.day, mode: row.mode, steps: JSON.parse(row.steps_json), cursor: row.cursor } : null;
  }

  #events(user: string): LearnerEvent[] {
    return readLearnerEvidence(this.#database, user);
  }

  todayActivity(user: string) {
    return readTodayLearningActivity(this.#database, user, this.#clock());
  }

  learningOverview(user: string) {
    const now = this.#clock();
    const events = this.#events(user);
    const n5 = buildN5Progress({ catalog: this.#catalog, events, user, now });
    return { activity: readLearningActivity(this.#database, user, now), n5, kana: this.#kanaPhase(user, now, events) };
  }

  hasPassedExit(user: string) {
    return Boolean(this.#database.prepare(
      "SELECT 1 FROM learning_sessions WHERE user_id = ? AND exit_passed = 1 LIMIT 1",
    ).get(user));
  }

  #kanaPhase(user: string, now: Date, events: LearnerEvent[]) {
    const recognitions = new Set<string>();
    const listenings = new Set<string>();
    const currentTime = now.getTime();
    for (const event of events) {
      if (!("outcome" in event) || event.user !== user || event.evidence !== "strong"
        || event.outcome !== "pass" || Date.parse(event.ts) > currentTime || !this.#byId.has(event.item)) continue;
      if (event.dim === "认读") recognitions.add(event.item);
      if (event.dim === "听辨") listenings.add(event.item);
    }
    const total = this.#hiragana.length;
    return {
      total, recognitionVerified: recognitions.size, listeningVerified: listenings.size,
      levelReady: total > 0 && recognitions.size === total && listenings.size === total,
      exitPassed: this.hasPassedExit(user),
    };
  }

  #progress(user: string, now: Date, events: LearnerEvent[]) {
    const mastery = replayKanaEvents(events, user, now);
    const count = (dim: "认读" | "听辨") => mastery.filter((state) => state.dim === dim && isKanaMastered(state)).length;
    const recognition = count("认读");
    const listening = count("听辨");
    const practiced = this.#database.prepare(`
      SELECT count(*) AS total FROM learning_answers WHERE user_id = ? AND review_due = 1
    `).get(user) as { total: number };
    return {
      mastery,
      progress: {
        recognition, listening, ...this.#kanaPhase(user, now, events),
        nextDue: mastery.map(({ due }) => due).sort()[0] ?? null,
        reviewed: practiced.total,
        learned: new Set(mastery.map(({ item }) => item)).size,
      },
    };
  }

  #particleMaterial(note: KanaParticleNote) {
    return this.#catalog.materials.find(({ id }) => id === note.exampleId);
  }

  #readingFocus(kana: Kana, learnQuestionId?: string): KanaReadingFocus | undefined {
    if (!trialContentEnabled()) return undefined;
    const note = kanaParticleNotes.get(kana.form);
    if (!note) return undefined;
    const material = this.#particleMaterial(note);
    return {
      kana: kana.form,
      isolatedReading: kana.reading,
      particleReading: note.particleReading,
      role: note.role,
      word: note.word,
      reminder: note.reminder,
      example: material && {
        kana: material.reading,
        romaji: note.exampleReading,
        meaning: material.zh,
        audio: material.audio && learnQuestionId ? `/api/study/audio/${learnQuestionId}?example=particle` : undefined,
      },
    };
  }

  #sokuonFocus(pairId: string | undefined): SokuonFocus | undefined {
    if (!pairId || !trialContentEnabled()) return undefined;
    const pair = this.#catalog.kanaDiscrimination.find(({ id }) => id === pairId);
    const meanings = sokuonMeanings.get(pairId);
    if (!pair || !meanings) return undefined;
    return {
      id: sokuonConcept,
      examples: pair.options.flatMap(({ kana, text, audio }, index) =>
        audio ? [{ kana, text, meaning: meanings[index], audio: releasedKanaAudioPath(`/${audio}`) }] : []),
    };
  }

  #publicQuestion(step: Step) {
    const kana = step.item ? this.#byId.get(step.item) : undefined;
    const prompt = ["learn", "read", "word", "exit"].includes(step.kind) ? step.kana : undefined;
    return {
      id: step.id, kind: step.kind, prompt, options: step.options,
      audio: step.kind === "read" ? undefined : audioUrl(step),
      reading: step.kind === "learn" ? kana?.reading : undefined,
      origin: step.kind === "learn" ? kana?.origin : undefined,
      hint: step.kind === "learn" ? kana?.hint : undefined,
      readingFocus: step.kind === "learn" && kana ? this.#readingFocus(kana, step.id) : undefined,
      sokuon: step.kind === "learn" ? this.#sokuonFocus(step.sokuonPair) : undefined,
    };
  }

  #plan(day: string, now: Date, minutes: number, mastery: KanaMastery[]) {
    const input = { date: day, now, budgetMinutes: minutes, kana: this.#hiragana, mastery };
    const full = planKanaDay(input);
    if (minutes < 2 || !full.steps.some(({ kind }) => kind === "learn")) return full;
    const withPracticeTime = planKanaDay({ ...input, budgetMinutes: minutes - practicePairSeconds / 60 });
    return withPracticeTime.steps.some(({ kind }) => kind === "learn") ? withPracticeTime : full;
  }

  #availableKana(plan: KanaDailyPlan, mastery: KanaMastery[]) {
    const available = new Set<string>();
    for (const { item } of plan.steps) {
      const kana = this.#byId.get(item);
      if (kana) available.add(kana.form);
    }
    for (const state of mastery) {
      const kana = this.#byId.get(state.item);
      if (kana && state.hasPassed) available.add(kana.form);
    }
    return available;
  }

  #dailyPlan(day: string, now: Date, minutes: number, mastery: KanaMastery[], events: LearnerEvent[]) {
    const plan = this.#plan(day, now, minutes, mastery);
    const available = this.#availableKana(plan, mastery);
    const normal = { plan, available, sokuon: undefined };
    if (!trialContentEnabled() || events.some((event) =>
      "kind" in event && event.kind === "concept_read" && event.concept === sokuonConcept)) return normal;

    const choosePair = (kana: ReadonlySet<string>) => this.#catalog.kanaDiscrimination.find((pair) =>
      pair.contrast === "gemination" && sokuonMeanings.has(pair.id) && canUseContrast(pair, kana));
    const sokuon = choosePair(available);
    if (!sokuon) return normal;
    if (minutes * 60 - plan.estimatedSeconds >= practicePairSeconds) return { plan, available, sokuon };

    // Reserve time even in a one-minute lesson when the pair is already familiar.
    const shorter = planKanaDay({ date: day, now, budgetMinutes: minutes - practicePairSeconds / 60, kana: this.#hiragana, mastery });
    const earlier = this.#availableKana(shorter, mastery);
    const ready = choosePair(earlier);
    return ready ? { plan: shorter, available: earlier, sokuon: ready } : normal;
  }

  #exitSummary(sessionId: string) {
    const answers = this.#database.prepare(
      "SELECT feedback_json, response_ms FROM learning_answers WHERE session_id = ? ORDER BY seq",
    ).all(sessionId) as { feedback_json: string; response_ms: number }[];
    const total = answers.length;
    const correct = answers.filter(({ feedback_json }) => JSON.parse(feedback_json).correct).length;
    const duration = answers.reduce((sum, { response_ms }) => sum + response_ms, 0);
    return { total, correct, averageMs: total ? Math.round(duration / total) : 0 };
  }

  view(user: string, minutes: number) {
    const now = this.#clock();
    const day = studyDay(now);
    const session = this.#session(user, day);
    const events = this.#events(user);
    const { mastery, progress } = this.#progress(user, now, events);
    const { plan, sokuon } = this.#dailyPlan(day, now, minutes, mastery, events);
    const current = session?.steps[session.cursor];
    const dailyCompleted = Boolean(this.#database.prepare(`
      SELECT 1 FROM learning_sessions WHERE user_id = ? AND day = ? AND mode = 'daily' AND cursor >= step_count
    `).get(user, day));
    const latestExit = this.#database.prepare(`
      SELECT id, exit_passed FROM learning_sessions
      WHERE user_id = ? AND mode = 'exit' AND cursor >= step_count ORDER BY rowid DESC LIMIT 1
    `).get(user) as { id: string; exit_passed: number } | undefined;
    return {
      day, dailyCompleted,
      exitResult: latestExit ? { ...this.#exitSummary(latestExit.id), passed: latestExit.exit_passed === 1 } : null,
      starterEnabled: trialContentEnabled(),
      due: mastery.filter(({ due }) => Date.parse(due) <= now.getTime()).length,
      newItems: dailyCompleted ? 0 : session?.day === day && session.mode === "daily"
        ? session.steps.filter(({ kind }) => kind === "learn").length
        : plan.steps.filter(({ kind }) => kind === "learn").length + Number(Boolean(sokuon)),
      lesson: session ? {
        id: session.id, position: Math.min(session.cursor + 1, session.steps.length), total: session.steps.length,
        mode: session.mode, question: current ? this.#publicQuestion(current) : null,
      } : null,
      progress,
    };
  }

  #words(available: Set<string>) {
    const words = new Set<string>();
    for (const record of this.#catalog.vocabularySkeleton) {
      for (const reading of record.readings) {
        if (reading.length >= 2 && [...reading].every((char) => available.has(char))) words.add(reading);
      }
    }
    return [...words];
  }

  #dailySteps(user: string, minutes: number, now: Date, day: string, reviewOnly: boolean): Step[] {
    const events = this.#events(user);
    const mastery = replayKanaEvents(events, user, now);
    const { plan, available, sokuon } = reviewOnly
      ? { plan: planKanaDay({ date: day, now, budgetMinutes: minutes, kana: this.#hiragana, mastery }), available: new Set<string>(), sokuon: undefined }
      : this.#dailyPlan(day, now, minutes, mastery, events);
    const entries = reviewOnly ? plan.steps.filter(({ kind }) => kind === "review") : plan.steps;
    const steps: Step[] = entries.map((entry) => {
      const item = this.#byId.get(entry.item);
      if (!item) throw new Error(`缺少假名知识点 ${entry.item}`);
      return {
        id: randomUUID(), item: item.id, kana: item.form, ...kanaStepAudio(item.audio),
        kind: entry.kind === "learn" ? "learn" : entry.dim === "认读" ? "read" : "listen", due: entry.kind === "review",
      };
    });
    const practiceSeconds = minutes * 60 - plan.estimatedSeconds;
    if (reviewOnly || (!sokuon && (!steps.length || practiceSeconds < 12))) return steps;

    const contrasts = !sokuon && practiceSeconds >= practicePairSeconds
      ? this.#catalog.kanaDiscrimination.filter((pair) => canUseContrast(pair, available)) : [];
    const options = sokuon?.options ?? (contrasts.length ? contrasts[randomInt(contrasts.length)].options : undefined);
    if (sokuon) {
      steps.push({ id: randomUUID(), kind: "learn", kana: "っ", sokuonPair: sokuon.id });
    } else {
      const words = this.#words(available).filter(word => !options?.some(({ kana }) => kana === word));
      if (words.length) steps.push({ id: randomUUID(), kind: "word", kana: words[randomInt(words.length)] });
    }
    if (options) {
      const target = options[randomInt(options.length)];
      steps.push({
        id: randomUUID(), kind: "contrast", kana: target.kana, ...kanaStepAudio(target.audio),
        options: options.map(({ kana }) => kana), sokuonPair: sokuon?.id,
      });
    }
    return steps;
  }

  start(user: string, minutes: number, mode: Mode = "daily") {
    return this.#runTransaction(() => {
      const now = this.#clock();
      const day = studyDay(now);
      const current = this.#session(user, day);
      if (current && current.cursor < current.steps.length) return this.view(user, minutes);
      const reviewOnly = Boolean(mode === "daily" && this.#database.prepare(
        "SELECT 1 FROM learning_sessions WHERE user_id = ? AND day = ? AND mode = 'daily'",
      ).get(user, day));

      let steps: Step[];
      if (mode === "exit") {
        const { progress } = this.#progress(user, now, this.#events(user));
        if (!progress.levelReady) throw new StudyError("两种平假名练习都完成后可开始出口测试。");
        if (progress.exitPassed) return this.view(user, minutes);
        const words = this.#words(new Set(this.#hiragana.map(({ form }) => form)));
        steps = [];
        while (steps.length < exitQuestionCount && words.length) {
          const [kana] = words.splice(randomInt(words.length), 1);
          steps.push({ id: randomUUID(), kind: "exit", kana });
        }
        if (steps.length !== exitQuestionCount) throw new StudyError("出口测试的词语暂不足 20 个。");
      } else {
        steps = this.#dailySteps(user, minutes, now, day, reviewOnly);
      }
      if (steps.length) this.#database.prepare(`
        INSERT INTO learning_sessions (id, user_id, day, mode, steps_json, step_count) VALUES (?, ?, ?, ?, ?, ?)
      `).run(randomUUID(), user, day, mode, JSON.stringify(steps), steps.length);
      return this.view(user, minutes);
    });
  }

  answer(user: string, minutes: number, questionId: string, raw: string, responseMs: number) {
    return this.#runTransaction(() => {
      const previous = this.#database.prepare(
        "SELECT feedback_json FROM learning_answers WHERE user_id = ? AND question_id = ?",
      ).get(user, questionId) as { feedback_json: string | null } | undefined;
      if (previous) return {
        state: this.view(user, minutes), feedback: previous.feedback_json ? JSON.parse(previous.feedback_json) as StudyFeedback : null,
      };

      const now = this.#clock();
      const occurredAt = now.toISOString();
      const session = this.#session(user, studyDay(now));
      const step = session?.steps[session.cursor];
      if (!session || !step || step.id !== questionId) throw new StudyError("这道题已经切换，请返回今日重新继续。");

      const { kind } = step;
      const graded = kind !== "learn";
      const correct = graded && gradeKanaAnswer(step.kana, raw, step.kind === "listen" || step.kind === "read");
      const record = step.item ? this.#byId.get(step.item) : undefined;
      const feedback = graded ? {
        correct, answer: step.kind === "read" ? record?.reading ?? step.kana : step.kana,
        hint: !correct ? record?.hint ?? (step.sokuonPair ? "再听一次，有小「っ」的一侧多一拍。" : undefined) : undefined,
        audio: audioUrl(step),
        readingFocus: !correct && record ? this.#readingFocus(record) : undefined,
      } : null;
      const evidence = step.item && (step.kind === "read" || step.kind === "listen") ? EventSchema.parse({
        user, item: step.item, dim: step.kind === "read" ? "认读" : "听辨",
        outcome: correct ? "pass" : "fail", evidence: "strong", modality: "typed",
        ts: occurredAt, response_ms: responseMs,
      }) : step.kind === "contrast" && step.sokuonPair && correct && trialContentEnabled() ? EventSchema.parse({
        user, kind: "concept_read", concept: sokuonConcept, ts: occurredAt,
      }) : null;
      const reviewDue = Boolean(step.due && !step.retry);
      this.#database.prepare(`
        INSERT INTO learning_answers (user_id, session_id, question_id, evidence_json, feedback_json, response_ms, review_due, submitted_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(user, session.id, questionId, evidence ? JSON.stringify(evidence) : null,
        feedback ? JSON.stringify(feedback) : null, responseMs, Number(reviewDue), occurredAt);
      if (graded) {
        appendLearnerAttempt(this.#database, {
          userId: user, source: "kana", attemptId: questionId, occurredAt, responseMs, correct, reviewDue, evidence,
          kana: { sessionId: session.id, questionKind: kind },
        });
      }

      if (graded && !correct && !step.retry && session.mode === "daily") {
        session.steps.push({ ...step, id: randomUUID(), retry: true });
      }
      const cursor = session.cursor + 1;
      const exit = session.mode === "exit" && cursor === session.steps.length ? this.#exitSummary(session.id) : undefined;
      const passed = exit?.total === exitQuestionCount && exit.correct >= exitPassCount;
      this.#database.prepare(`
        UPDATE learning_sessions SET cursor = ?, steps_json = ?, step_count = ?, exit_passed = ? WHERE id = ?
      `).run(cursor, JSON.stringify(session.steps), session.steps.length, Number(passed), session.id);
      if (passed) {
        appendLearnerMilestone(this.#database, { userId: user, kind: "exit_passed", targetId: session.id, occurredAt });
      }
      return { state: this.view(user, minutes), feedback };
    });
  }

  audioFile(user: string, questionId: string, example?: "particle") {
    const session = this.#session(user, studyDay(this.#clock()));
    const index = session?.steps.findIndex(({ id }) => id === questionId) ?? -1;
    if (!session || index < 0 || index > session.cursor) return null;
    const step = session.steps[index];
    if (example !== "particle") {
      if (trialContentEnabled()) {
        const saved = step.trialAsset ?? step.asset;
        if (!saved) return null;
        const legacy = legacyKanaAudioPath(saved);
        if (step.kind === "contrast" && !step.item) return this.#contrastAudioByLegacyPath.get(legacy) ?? saved;
        const current = step.item ? this.#byId.get(step.item)?.audio : undefined;
        return current && legacyKanaAudioPath(current) === legacy ? current : saved;
      }
      const legacy = step.asset && legacyKanaAudioPath(step.asset);
      const prefix = "audio/kana/";
      return legacy?.startsWith(prefix) && isLegacyKanaAudioFilename(legacy.slice(prefix.length)) ? legacy : null;
    }
    if (!trialContentEnabled()) return null;
    const note = step.kind === "learn" ? kanaParticleNotes.get(step.kana) : undefined;
    return note ? this.#particleMaterial(note)?.audio ?? null : null;
  }
}

let learning: LearningCycle | undefined;

export function getLearningCycle() {
  return learning ??= new LearningCycle(getDatabase(), loadContent());
}
