import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { type ContentCatalog, loadContent } from "../content/load.ts";
import { resolveContentScope, studyContentForScope, type ContentScope } from "../content/release-scope.ts";
import type { LearnerEvent } from "../domain/learner.ts";
import type { StudyFeedback } from "../domain/study.ts";
import { getDatabase } from "./database.ts";
import { KanaAudio } from "./kana-audio.ts";
import { didPassKanaExit, KanaLesson, type KanaStep } from "./kana-lesson.ts";
import { isKanaMastered, replayKanaEvents } from "./kana-study.ts";
import {
  appendLearnerAttempt, appendLearnerMilestone, readKanaExitSummary, readLearnerEvidence, readLearnerMilestoneTargets,
  rememberKanaAudioDelivery, takeKanaAudioVersions,
} from "./learner-events.ts";
import { readLearningActivity, readTodayLearningActivity, studyDay } from "./learning-activity.ts";
import { buildN5Progress } from "./n5-progress.ts";

type Mode = "daily" | "exit";
type Session = {
  id: string;
  day: string;
  mode: Mode;
  steps: KanaStep[];
  cursor: number;
};
type SessionRow = Omit<Session, "steps"> & { steps_json: string };

export class StudyError extends Error {}

export class LearningCycle {
  readonly #database: DatabaseSync;
  readonly #catalog: ContentCatalog;
  readonly #clock: () => Date;
  readonly #kanaLesson: KanaLesson;

  constructor(database: DatabaseSync, catalog: ContentCatalog, clock: () => Date = () => new Date(),
    scope: ContentScope = resolveContentScope()) {
    this.#database = database;
    this.#catalog = studyContentForScope(catalog, scope);
    this.#clock = clock;
    const conceptMarks = new Set(catalog.kanaConcepts.map(({ body }) => body.prompt));
    const audio = new KanaAudio(catalog);
    const trial = scope === "trial";
    this.#kanaLesson = new KanaLesson(this.#catalog, conceptMarks, (step) => audio.file(step, trial));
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
    const kana = this.#kanaPhase(user, now, events);
    const n5 = buildN5Progress({ catalog: this.#catalog, events, user, now, scheduleHiragana: !kana.kanaGraduated });
    return { activity: readLearningActivity(this.#database, user, now), n5, kana };
  }

  hasPassedExit(user: string) {
    return readLearnerMilestoneTargets(this.#database, user, "exit_passed").size > 0;
  }

  #kanaGraduated(user: string, exitPassed = this.hasPassedExit(user)) {
    if (!exitPassed) return false;
    const started = this.#database.prepare("SELECT 1 FROM starter_study_progress WHERE user_id = ? LIMIT 1").get(user);
    return Boolean(started) || readLearnerMilestoneTargets(this.#database, user, "starter_completed").size > 0;
  }

  #kanaPhase(user: string, now: Date, events: LearnerEvent[]) {
    const recognitions = new Set<string>();
    const listenings = new Set<string>();
    const currentTime = now.getTime();
    for (const event of events) {
      if (!("outcome" in event) || event.user !== user || event.evidence !== "strong"
        || event.outcome !== "pass" || Date.parse(event.ts) > currentTime || !this.#kanaLesson.hasKana(event.item)) continue;
      if (event.dim === "认读") recognitions.add(event.item);
      if (event.dim === "听辨") listenings.add(event.item);
    }
    const total = this.#kanaLesson.hiragana.length;
    const exitPassed = this.hasPassedExit(user);
    return {
      total, recognitionVerified: recognitions.size, listeningVerified: listenings.size,
      levelReady: total > 0 && recognitions.size === total && listenings.size === total,
      exitPassed, kanaGraduated: this.#kanaGraduated(user, exitPassed),
    };
  }

  #progress(user: string, now: Date, events: LearnerEvent[]) {
    const mastery = replayKanaEvents(events, user, now, this.#kanaLesson.hiragana);
    const count = (dim: "认读" | "听辨") => mastery.filter((state) => state.dim === dim && isKanaMastered(state)).length;
    const recognition = count("认读");
    const listening = count("听辨");
    const practiced = this.#database.prepare(`
      SELECT count(*) AS total FROM learning_answers WHERE user_id = ? AND review_due = 1
    `).get(user) as { total: number };
    const kana = this.#kanaPhase(user, now, events);
    return {
      mastery,
      progress: {
        recognition, listening, ...kana,
        nextDue: kana.kanaGraduated ? null : mastery.map(({ due }) => due).sort()[0] ?? null,
        reviewed: practiced.total,
        learned: new Set(mastery.map(({ item }) => item)).size,
      },
    };
  }

  view(user: string, minutes: number) {
    const now = this.#clock();
    const day = studyDay(now);
    const events = this.#events(user);
    const { mastery, progress } = this.#progress(user, now, events);
    const session = progress.kanaGraduated ? null : this.#session(user, day);
    const current = session?.steps[session.cursor];
    const dailyCompleted = Boolean(this.#database.prepare(`
      SELECT 1 FROM learning_sessions WHERE user_id = ? AND day = ? AND mode = 'daily' AND cursor >= step_count
    `).get(user, day));
    let newItems = 0;
    if (!progress.kanaGraduated && !dailyCompleted) {
      if (session?.day === day && session.mode === "daily") {
        newItems = session.steps.filter(({ kind }) => kind === "learn").length;
      } else {
        const { plan, sokuon } = this.#kanaLesson.dailyPlan(day, now, minutes, mastery, events);
        newItems = plan.steps.filter(({ kind }) => kind === "learn").length + Number(Boolean(sokuon));
      }
    }
    const latestExit = this.#database.prepare(`
      SELECT id FROM learning_sessions
      WHERE user_id = ? AND mode = 'exit' AND cursor >= step_count ORDER BY rowid DESC LIMIT 1
    `).get(user) as { id: string } | undefined;
    return {
      day, dailyCompleted,
      exitResult: latestExit ? {
        ...readKanaExitSummary(this.#database, user, latestExit.id),
        passed: readLearnerMilestoneTargets(this.#database, user, "exit_passed").has(latestExit.id),
      } : null,
      starterEnabled: this.#catalog.starterLessons.length > 0,
      due: progress.kanaGraduated ? 0 : mastery.filter(({ due }) => Date.parse(due) <= now.getTime()).length,
      newItems,
      lesson: session ? {
        id: session.id, position: Math.min(session.cursor + 1, session.steps.length), total: session.steps.length,
        mode: session.mode, question: current ? this.#kanaLesson.publicQuestion(current) : null,
      } : null,
      progress,
    };
  }

  start(user: string, minutes: number, mode: Mode = "daily") {
    return this.#runTransaction(() => {
      if (this.#kanaGraduated(user)) return this.view(user, minutes);
      const now = this.#clock();
      const day = studyDay(now);
      const current = this.#session(user, day);
      if (current && current.cursor < current.steps.length) return this.view(user, minutes);
      const reviewOnly = Boolean(mode === "daily" && this.#database.prepare(
        "SELECT 1 FROM learning_sessions WHERE user_id = ? AND day = ? AND mode = 'daily'",
      ).get(user, day));

      let steps: KanaStep[];
      if (mode === "exit") {
        const { progress } = this.#progress(user, now, this.#events(user));
        if (progress.exitPassed) return this.view(user, minutes);
        if (!progress.levelReady) throw new StudyError("两种平假名练习都完成后可开始出口测试。");
        const exitSteps = this.#kanaLesson.exitSteps();
        if (!exitSteps) throw new StudyError("出口测试的词语暂不足 20 个。");
        steps = exitSteps;
      } else {
        const events = this.#events(user);
        const mastery = replayKanaEvents(events, user, now, this.#kanaLesson.hiragana);
        steps = this.#kanaLesson.dailySteps(day, now, minutes, mastery, events, reviewOnly);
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
      if (this.#kanaGraduated(user)) throw new StudyError("假名入门已完成，请从今日继续学习。");

      const now = this.#clock();
      const occurredAt = now.toISOString();
      const session = this.#session(user, studyDay(now));
      const step = session?.steps[session.cursor];
      if (!session || !step || step.id !== questionId) throw new StudyError("这道题已经切换，请返回今日重新继续。");

      const { kind } = step;
      const { correct, feedback, evidence } = this.#kanaLesson.grade(step, raw, user, occurredAt, responseMs);
      const reviewDue = Boolean(step.due && !step.retry);
      this.#database.prepare(`
        INSERT INTO learning_answers (user_id, session_id, question_id, evidence_json, feedback_json, response_ms, review_due, submitted_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(user, session.id, questionId, evidence ? JSON.stringify(evidence) : null,
        feedback ? JSON.stringify(feedback) : null, responseMs, Number(reviewDue), occurredAt);
      if (kind !== "learn") {
        const prompt = JSON.stringify([kind, step.item ?? null, step.kana, step.options ?? [], step.sokuonPair ?? null]);
        appendLearnerAttempt(this.#database, {
          userId: user, source: "kana", attemptId: questionId, occurredAt, responseMs, correct, reviewDue, evidence,
          kana: { sessionId: session.id, questionKind: kind },
          contentVersion: createHash("sha256").update(prompt).digest("hex"),
          audioVersions: takeKanaAudioVersions(this.#database, user, questionId),
        });
      }

      if (kind !== "learn" && !correct && !step.retry && session.mode === "daily") {
        session.steps.push({ ...step, id: randomUUID(), retry: true });
      }
      const cursor = session.cursor + 1;
      const exit = session.mode === "exit" && cursor === session.steps.length
        ? readKanaExitSummary(this.#database, user, session.id) : undefined;
      const passed = didPassKanaExit(exit);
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
    return this.#kanaLesson.audioFile(step, example);
  }

  recordAudioDelivery(user: string, questionId: string, bytes: Uint8Array) {
    const session = this.#session(user, studyDay(this.#clock()));
    const question = session?.steps[session.cursor];
    if (question?.id !== questionId || question.kind === "learn") return;
    const version = createHash("sha256").update(bytes).digest("hex");
    rememberKanaAudioDelivery(this.#database, user, questionId, version);
  }
}

let learning: LearningCycle | undefined;

export function getLearningCycle() {
  return learning ??= new LearningCycle(getDatabase(), loadContent());
}
