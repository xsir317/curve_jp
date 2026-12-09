import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { type ContentCatalog, loadContent } from "../content/load.ts";
import { resolveContentScope, studyContentForScope, type ContentScope } from "../content/release-scope.ts";
import type { FormalStudyLevel } from "../domain/formal-study.ts";
import type { LearnerEvent } from "../domain/learner.ts";
import type { StudyFeedback } from "../domain/study.ts";
import { audioAssetId } from "./audio-asset.ts";
import { getDatabase } from "./database.ts";
import { buildFormalStudyProgress } from "./formal-study-progress.ts";
import { KanaAudio } from "./kana-audio.ts";
import { remainingKanaSeconds } from "./kana-budget.ts";
import { didPassKanaExit, KanaLesson, kanaReviewsCompletedToday, type KanaStep } from "./kana-lesson.ts";
import { isKanaMastered, kanaAnswerSeconds, replayKanaEvents, type KanaScript } from "./kana-study.ts";
import { katakanaEligible } from "./katakana-content.ts";
import {
  appendLearnerAttempt, appendLearnerMilestone, readKanaExitSummary, readKanaExitTargets, readLearnerEvents, readLearnerEvidence, readLearnerMilestoneTargets,
  rememberKanaAudioDelivery, takeKanaAudioVersions,
} from "./learner-events.ts";
import { readLearningActivity, readTodayLearningActivity, studyDay } from "./learning-activity.ts";
import { buildN5Progress } from "./n5-progress.ts";
import { configuredN5StudyCourse, startsAtFormalN5 } from "./n5-study.ts";

type Mode = "daily" | "exit";
type StartMode = Mode | "extra-review";
const extraReviewMinutes = 5;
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
  readonly #script: KanaScript;
  readonly #trial: boolean;

  constructor(database: DatabaseSync, catalog: ContentCatalog, clock: () => Date = () => new Date(),
    scope: ContentScope = resolveContentScope(), script: KanaScript = "hiragana") {
    this.#database = database;
    this.#catalog = studyContentForScope(catalog, scope);
    this.#clock = clock;
    const conceptMarks = new Set(catalog.kanaConcepts.map(({ body }) => body.prompt));
    const audio = new KanaAudio(catalog);
    this.#trial = scope === "trial";
    this.#script = script;
    this.#kanaLesson = new KanaLesson(this.#catalog, conceptMarks, (step) => audio.file(step, this.#trial), script);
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
      WHERE user_id = ? AND kana_script = ? AND (cursor < step_count OR day = ?)
      ORDER BY (cursor < step_count) DESC, rowid DESC LIMIT 1
    `).get(user, this.#script, day) as SessionRow | undefined;
    return row ? { id: row.id, day: row.day, mode: row.mode, steps: JSON.parse(row.steps_json), cursor: row.cursor } : null;
  }

  #events(user: string): LearnerEvent[] {
    return readLearnerEvidence(this.#database, user);
  }

  todayActivity(user: string) {
    return readTodayLearningActivity(this.#database, user, this.#clock());
  }

  learningOverview(user: string, formalStudyLevel?: FormalStudyLevel) {
    const now = this.#clock();
    const events = this.#events(user);
    const kana = this.#kanaPhase(user, now, events);
    const completedStarterLessons = readLearnerMilestoneTargets(this.#database, user, "starter_completed");
    const kataEligible = this.#katakanaEligible(user, completedStarterLessons);
    const katakana = kataEligible ? this.#phase(user, now, events,
      this.#catalog.knowledgePoints.filter((item) => item.type === "kana").filter(({ form }) => /^[ァ-ヶ]$/u.test(form)),
      "katakana") : null;
    const directStart = this.#trial && startsAtFormalN5(this.#database, user);
    const course = kataEligible || directStart ? configuredN5StudyCourse(this.#catalog) : undefined;
    const n5 = buildN5Progress({ catalog: this.#catalog, events, user, now, scheduleHiragana: !kana.kanaGraduated,
      katakanaAvailable: kataEligible, scheduleKatakana: kataEligible && !katakana?.kanaGraduated,
      completedStarterLessons,
      units: course?.units.filter(({ requiresKatakana }) => !requiresKatakana || directStart || katakana?.exitPassed) });
    const learnerLog = readLearnerEvents(this.#database, user);
    const formalStudy = buildFormalStudyProgress(learnerLog, user, now, formalStudyLevel);
    return { activity: readLearningActivity(this.#database, user, now, learnerLog), n5, kana, katakana, ...(formalStudy && { formalStudy }) };
  }

  hasPassedExit(user: string, script = this.#script) {
    return readKanaExitTargets(this.#database, user, script).size > 0;
  }

  #katakanaEligible(user: string, completedStarterLessons?: ReadonlySet<string>) {
    return this.#trial && this.hasPassedExit(user, "hiragana") && katakanaEligible(this.#catalog,
      completedStarterLessons ?? readLearnerMilestoneTargets(this.#database, user, "starter_completed"));
  }

  #kanaPhase(user: string, now: Date, events: LearnerEvent[]) {
    return this.#phase(user, now, events, this.#kanaLesson.items, this.#script);
  }

  #phase(user: string, now: Date, events: LearnerEvent[], items: readonly { id: string }[], script: KanaScript) {
    const recognitions = new Set<string>();
    const listenings = new Set<string>();
    const currentTime = now.getTime();
    const ids = new Set(items.map(({ id }) => id));
    for (const event of events) {
      if (!("outcome" in event) || event.user !== user || event.evidence !== "strong"
        || event.outcome !== "pass" || Date.parse(event.ts) > currentTime || !ids.has(event.item)) continue;
      if (event.dim === "认读") recognitions.add(event.item);
      if (event.dim === "听辨") listenings.add(event.item);
    }
    const total = items.length;
    const exitPassed = this.hasPassedExit(user, script);
    return {
      total, recognitionVerified: recognitions.size, listeningVerified: listenings.size,
      levelReady: total > 0 && recognitions.size === total && listenings.size === total,
      exitPassed, kanaGraduated: exitPassed,
    };
  }

  #progress(user: string, now: Date, events: LearnerEvent[]) {
    const mastery = replayKanaEvents(events, user, now, this.#kanaLesson.items);
    const count = (dim: "认读" | "听辨") => mastery.filter((state) => state.dim === dim && isKanaMastered(state)).length;
    const recognition = count("认读");
    const listening = count("听辨");
    const practiced = this.#database.prepare(`
      SELECT count(*) AS total FROM learning_answers AS answer JOIN learning_sessions AS session ON session.id = answer.session_id
      WHERE answer.user_id = ? AND session.kana_script = ? AND answer.review_due = 1
    `).get(user, this.#script) as { total: number };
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
    const completedStarterLessons = this.#trial ? readLearnerMilestoneTargets(this.#database, user, "starter_completed") : undefined;
    const kataEligible = this.#katakanaEligible(user, completedStarterLessons);
    const starterReviewEnabled = this.#script === "hiragana" && progress.exitPassed
      && this.#catalog.starterLessons.some(({ id }) => completedStarterLessons?.has(id));
    const eligible = this.#script === "hiragana" || kataEligible;
    const enabled = this.#script === "hiragana" || this.#trial;
    const active = eligible && !progress.kanaGraduated;
    const session = active ? this.#session(user, day) : null;
    const current = session?.steps[session.cursor];
    const remainingSeconds = remainingKanaSeconds(this.#database, user, day, minutes);
    const exhausted = remainingSeconds < kanaAnswerSeconds;
    const reviewedToday = kanaReviewsCompletedToday(events, day);
    const due = active ? mastery.filter(({ item, dim, due }) => Date.parse(due) <= now.getTime()
      && !reviewedToday.has(`${item}:${dim}`)).length : 0;
    const dailyCompleted = Boolean(this.#database.prepare(`
      SELECT 1 FROM learning_sessions WHERE user_id = ? AND kana_script = ? AND day = ? AND mode = 'daily' AND cursor >= step_count
    `).get(user, this.#script, day));
    let newItems = 0;
    if (active && !dailyCompleted) {
      if (session?.day === day && session.mode === "daily") {
        newItems = session.steps.filter(({ kind, reviewPreview }) => kind === "learn" && !reviewPreview).length;
      } else if (!exhausted) {
        const { plan, sokuon } = this.#kanaLesson.dailyPlan(day, now, remainingSeconds / 60, mastery, events);
        newItems = plan.steps.filter(({ kind }) => kind === "learn").length + Number(Boolean(sokuon));
      }
    }
    const latestExit = this.#database.prepare(`
      SELECT id FROM learning_sessions
      WHERE user_id = ? AND kana_script = ? AND mode = 'exit' AND cursor >= step_count ORDER BY rowid DESC LIMIT 1
    `).get(user, this.#script) as { id: string } | undefined;
    return {
      day, dailyCompleted, enabled, eligible, katakanaEligible: kataEligible,
      exitResult: eligible && latestExit ? {
        ...readKanaExitSummary(this.#database, user, latestExit.id),
        passed: readKanaExitTargets(this.#database, user, this.#script).has(latestExit.id),
      } : null,
      starterEnabled: this.#catalog.starterLessons.length > 0,
      starterReviewEnabled,
      kanaBudget: { remainingSeconds, exhausted, extraReviewAvailable: exhausted && due > 0 && !current },
      due,
      newItems,
      lesson: session ? {
        id: session.id, position: Math.min(session.cursor + 1, session.steps.length), total: session.steps.length,
        mode: session.mode, question: current ? this.#kanaLesson.publicQuestion(current) : null,
      } : null,
      progress: eligible ? progress : { ...progress, nextDue: null },
    };
  }

  start(user: string, minutes: number, mode: StartMode = "daily") {
    return this.#runTransaction(() => {
      if (this.hasPassedExit(user) || (this.#script === "katakana" && !this.#katakanaEligible(user))) {
        return this.view(user, minutes);
      }
      const now = this.#clock();
      const day = studyDay(now);
      const current = this.#session(user, day);
      if (current && current.cursor < current.steps.length) return this.view(user, minutes);

      let steps: KanaStep[];
      if (mode === "exit") {
        const { levelReady } = this.#kanaPhase(user, now, this.#events(user));
        const assessment = this.#script === "katakana" ? "片假名入门验证" : "平假名阶段测试";
        if (!levelReady) throw new StudyError(`完成认读和听辨练习后可开始${assessment}。`);
        const exitSteps = this.#kanaLesson.exitSteps();
        if (!exitSteps) throw new StudyError(`${assessment}的词语暂不足 20 个。`);
        steps = exitSteps;
      } else {
        const remainingSeconds = remainingKanaSeconds(this.#database, user, day, minutes);
        const exhausted = remainingSeconds < kanaAnswerSeconds;
        const extra = mode === "extra-review";
        if (exhausted !== extra) return this.view(user, minutes);
        const events = this.#events(user);
        const mastery = replayKanaEvents(events, user, now, this.#kanaLesson.items);
        const reviewOnly = extra || Boolean(this.#database.prepare(
          "SELECT 1 FROM learning_sessions WHERE user_id = ? AND kana_script = ? AND day = ? AND mode = 'daily'",
        ).get(user, this.#script, day));
        const planMinutes = extra ? Math.min(minutes, extraReviewMinutes) : remainingSeconds / 60;
        steps = this.#kanaLesson.dailySteps(day, now, planMinutes, mastery, events, reviewOnly);
      }
      if (steps.length) this.#database.prepare(`
        INSERT INTO learning_sessions (id, user_id, day, mode, steps_json, step_count, kana_script) VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(randomUUID(), user, day, mode === "exit" ? mode : "daily", JSON.stringify(steps), steps.length, this.#script);
      return this.view(user, minutes);
    });
  }

  answer(user: string, minutes: number, questionId: string, raw: string, responseMs: number) {
    return this.#runTransaction(() => {
      if (this.#script === "katakana" && !this.#katakanaEligible(user)) throw new StudyError("片假名练习尚未开放。");
      const previous = this.#database.prepare(
        `SELECT answer.feedback_json FROM learning_answers AS answer JOIN learning_sessions AS session ON session.id = answer.session_id
         WHERE answer.user_id = ? AND answer.question_id = ? AND session.kana_script = ?`,
      ).get(user, questionId, this.#script) as { feedback_json: string | null } | undefined;
      if (previous) return {
        state: this.view(user, minutes), feedback: previous.feedback_json ? JSON.parse(previous.feedback_json) as StudyFeedback : null,
      };
      if (this.hasPassedExit(user)) throw new StudyError("假名入门已完成，请从今日继续学习。");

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
        const context = [kind, step.item ?? null, step.kana, step.options ?? [], step.sokuonPair ?? null];
        const prompt = JSON.stringify(this.#script === "hiragana" ? context : [...context, this.#script, step.meaning ?? null]);
        appendLearnerAttempt(this.#database, {
          userId: user, source: "kana", attemptId: questionId, occurredAt, responseMs, correct, reviewDue, evidence,
          kana: { sessionId: session.id, questionKind: kind },
          contentVersion: createHash("sha256").update(prompt).digest("hex"),
          audioVersions: takeKanaAudioVersions(this.#database, user, questionId),
          submission: step.options ? (step.options.includes(raw) ? { kind: "choice", value: raw } : undefined)
            : { kind: "typed", value: raw },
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
    if (this.#script === "katakana" && !this.#katakanaEligible(user)) return null;
    const session = this.#session(user, studyDay(this.#clock()));
    const index = session?.steps.findIndex(({ id }) => id === questionId) ?? -1;
    if (!session || index < 0 || index > session.cursor) return null;
    const step = session.steps[index];
    return this.#kanaLesson.audioFile(step, example);
  }

  canPlayCourseAudio(user: string, asset: string): boolean {
    const session = this.#session(user, studyDay(this.#clock()));
    return session?.steps.slice(0, session.cursor + 1).some((step) => step.kind === "learn" && step.sokuonPair &&
      this.#kanaLesson.publicQuestion(step).sokuon?.examples.some(({ audio }) => audioAssetId(audio) === asset)) ?? false;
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
let katakana: LearningCycle | undefined;

export function getLearningCycle(script: KanaScript = "hiragana") {
  if (script === "hiragana") return learning ??= new LearningCycle(getDatabase(), loadContent());
  return katakana ??= new LearningCycle(getDatabase(), loadContent(), undefined, resolveContentScope(), "katakana");
}
