import { randomInt, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { getN4CoursePackage } from "../content/n4-course.ts";
import type { N4Card, N4Course, N4Lesson, N4Question } from "../domain/n4-study.ts";
import type { N4AnswerRequest, N4StepRequest, N4StudyFeedback, N4StudyState, N4StudyStep } from "../domain/n4-study-session.ts";
import { readStartingLevel } from "./accounts.ts";
import { getDatabase } from "./database.ts";
import { formalStudyRemaining, reserveFormalStudy } from "./formal-study-quota.ts";
import { gradeKanaAnswer } from "./kana-study.ts";
import { studyDay } from "./learning-activity.ts";
import { appendStudyAttempt, readLearnerEvidence } from "./learner-events.ts";
import { replayMastery } from "./mastery.ts";
import { getN5StudyService } from "./n5-study.ts";
import { planStudyDay, type StudyTarget } from "./study-planner.ts";

type SavedStep = { id: string; kind: "card"; card: N4Card } | { id: string; kind: "question"; question: N4Question };
type Plan = { version: string; mode: "lesson" | "review"; lessonId?: string; title: string; steps: SavedStep[];
  audioVersions?: Record<string, string> };
type Session = { id: string; cursor: number; plan: Plan; feedback: N4StudyFeedback | null };
type StoredSession = { id: string; cursor: number; plan: string; feedback: string | null };
type Options = { clock?: () => Date; eligible?: (user: string) => boolean; audioVersions?: Record<string, string> };

export class N4StudyError extends Error {}

export function lockedN4Study(): N4StudyState {
  return { phase: "locked", modules: [], due: 0 };
}

function questionStep(question: N4Question): SavedStep {
  const options = question.options?.slice();
  for (let index = (options?.length ?? 0) - 1; options && index > 0; index--) {
    const other = randomInt(index + 1);
    [options[index], options[other]] = [options[other], options[index]];
  }
  return { id: randomUUID(), kind: "question", question: { ...question, options } };
}

function normalizeAnswer(value: string) {
  return value.normalize("NFKC").replace(/[\s、。,.!?]+/gu, "");
}

function grade(answer: string, question: N4Question) {
  if (!answer.trim()) return false;
  if (question.kind === "choice") {
    if (!question.options?.includes(answer)) throw new N4StudyError("请选择本题的一个选项。");
    return question.accepted.includes(answer);
  }
  const normalized = normalizeAnswer(answer);
  return question.accepted.some((expected) => {
    const reference = normalizeAnswer(expected);
    return (question.kind === "text" && reference === normalized) || gradeKanaAnswer(reference, normalized, false);
  });
}

function audioUrl(key: string) {
  return `/api/n4-study/audio/${key}`;
}

function questionAudio({ audio, audioClips = [] }: N4Question) {
  return [audio, ...audioClips.map((clip) => clip.audio)].filter((reference) => reference !== undefined);
}

function publicStep(step: SavedStep, feedback: N4StudyFeedback | null): N4StudyStep {
  const { id } = step;
  if (step.kind === "card") {
    return { id, kind: "card", card: {
      ...step.card,
      audio: step.card.audio ? audioUrl(`${id}-card`) : undefined,
      examples: step.card.examples.map((example, index) => ({ ...example,
        audio: example.audio ? audioUrl(`${id}-example-${index}`) : undefined,
      })),
    } };
  }
  const { id: questionId, kind, prompt, options, audio, audioClips } = step.question;
  return { id, kind: "question", question: { id: questionId, kind, prompt, options,
    ...(audio && { audio: audioUrl(`${id}-question`) }),
    ...(audioClips && { audioClips: audioClips.map(({ role }, index) => ({ role, audio: audioUrl(`${id}-clip-${index}`) })) }),
  }, ...(feedback && { feedback }) };
}

function activeStep(session: Session | undefined) {
  return session?.plan.steps[session.cursor];
}

function newItemsInLesson(lesson: N4Lesson): number {
  return lesson.cards.filter(({ kind }) => kind === "vocabulary" || kind === "grammar").length;
}

export class N4StudyService {
  readonly #database: DatabaseSync;
  readonly #course: N4Course;
  readonly #lessons: N4Course["modules"][number]["lessons"];
  readonly #questions: N4Question[];
  readonly #clock: () => Date;
  readonly #eligible: (user: string) => boolean;
  readonly #audioVersions: Record<string, string>;

  constructor(database: DatabaseSync, course: N4Course, options: Options = {}) {
    this.#database = database;
    this.#course = course;
    this.#lessons = course.modules.flatMap(({ lessons }) => lessons);
    this.#questions = this.#lessons.flatMap(({ questions }) => questions).filter(({ evidence }) => evidence !== "weak");
    this.#clock = options.clock ?? (() => new Date());
    this.#eligible = options.eligible ?? (() => true);
    this.#audioVersions = options.audioVersions ?? {};
  }

  isEligible(user: string): boolean {
    return this.#eligible(user);
  }

  #requireEligible(user: string) {
    if (!this.isEligible(user)) throw new N4StudyError("完成 N5 正式日课后，可以开始 N4 课程。");
  }

  #transaction<T>(work: () => T): T {
    this.#database.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      this.#database.exec("COMMIT");
      return result;
    } catch (error) {
      this.#database.exec("ROLLBACK");
      throw error;
    }
  }

  #session(user: string): Session | undefined {
    const stored = this.#database.prepare("SELECT id, cursor, plan, feedback FROM n4_study_sessions WHERE user_id = ?")
      .get(user) as StoredSession | undefined;
    if (!stored) return;
    return { id: stored.id, cursor: stored.cursor, plan: JSON.parse(stored.plan),
      feedback: stored.feedback ? JSON.parse(stored.feedback) : null };
  }

  #completed(user: string) {
    return new Set(this.#database.prepare("SELECT lesson_id FROM n4_study_lessons WHERE user_id = ?").all(user)
      .map(({ lesson_id }) => String(lesson_id)));
  }

  #profileMinutes(user: string) {
    const profile = this.#database.prepare("SELECT minutes FROM account_profiles WHERE user_id = ?").get(user);
    return typeof profile?.minutes === "number" ? profile.minutes : 20;
  }

  #dueQuestions(user: string, now: Date, budgetMinutes = Infinity) {
    const seen = new Set(this.#database.prepare("SELECT card_id FROM n4_study_exposures WHERE user_id = ?").all(user)
      .map(({ card_id }) => String(card_id)));
    if (!seen.size) return [];
    const candidates = new Map<string, Map<N4Question["dimension"], N4Question>>();
    for (const question of this.#questions) {
      if (!seen.has(question.cardId)) continue;
      const dimensions = candidates.get(question.item) ?? new Map();
      if (!dimensions.has(question.dimension)) dimensions.set(question.dimension, question);
      candidates.set(question.item, dimensions);
    }
    if (!candidates.size) return [];
    const targets: StudyTarget[] = [...candidates].map(([id, dimensions]) => ({ id, dimensions: [...dimensions.keys()],
      prerequisites: [], introductionSeconds: 0, answerSeconds: 30 }));
    const evidence = readLearnerEvidence(this.#database, user).filter((event) =>
      "outcome" in event && candidates.get(event.item)?.has(event.dim));
    const mastery = replayMastery(evidence, user, now);
    const plan = planStudyDay({ date: studyDay(now), now, budgetMinutes: Number.isFinite(budgetMinutes) ? budgetMinutes :
      this.#questions.length, targets, mastery, reviewOnly: true });
    return plan.steps.flatMap((step) => {
      if (step.kind !== "review") return [];
      const question = candidates.get(step.item)?.get(step.dim);
      return question ? [question] : [];
    });
  }

  #view(user: string, now: Date, session = this.#session(user)): N4StudyState {
    const completed = this.#completed(user);
    const nextLesson = this.#lessons.find(({ id }) => !completed.has(id));
    const current = activeStep(session);
    const modules: N4StudyState["modules"] = this.#course.modules.map(({ id, title, lessons }) => ({ id, title,
      lessons: lessons.map(({ id, title }) => ({ id, title,
        status: completed.has(id) ? "done" : current && session?.plan.lessonId === id ? "active" :
          id === nextLesson?.id ? "ready" : "locked",
      })),
    }));
    if (session && current) {
      const { id, plan, cursor, feedback } = session;
      return { phase: "active", modules, due: 0,
        session: { id, mode: plan.mode, lessonId: plan.lessonId, title: plan.title, cursor, total: plan.steps.length,
          step: publicStep(current, feedback) },
      };
    }
    const due = this.#dueQuestions(user, now).length;
    return { phase: nextLesson || due ? "ready" : "done", modules, due,
      ...(nextLesson && { newStudy: { remaining: formalStudyRemaining(this.#database, user, now),
        nextLessonSize: newItemsInLesson(nextLesson) } }) };
  }

  view(user: string): N4StudyState {
    return this.isEligible(user) ? this.#view(user, this.#clock()) : lockedN4Study();
  }

  #save(user: string, plan: Plan, now: Date, newItems?: number) {
    const refs = plan.steps.flatMap((step) => step.kind === "card"
      ? [step.card.audio, ...step.card.examples.map(({ audio }) => audio)]
      : questionAudio(step.question));
    plan.audioVersions = Object.fromEntries(refs.flatMap((ref) =>
      ref && Object.hasOwn(this.#audioVersions, ref) ? [[ref, this.#audioVersions[ref]]] : []));
    const session: Session = { id: randomUUID(), plan, cursor: 0, feedback: null };
    if (newItems !== undefined) {
      reserveFormalStudy(this.#database, { user, now, level: "N4", sessionId: session.id, count: newItems });
    }
    this.#database.prepare(`
      INSERT INTO n4_study_sessions (user_id, id, plan, cursor) VALUES (?, ?, ?, 0)
      ON CONFLICT(user_id) DO UPDATE SET id = excluded.id, plan = excluded.plan, cursor = 0, feedback = NULL
    `).run(user, session.id, JSON.stringify(plan));
    return this.#view(user, now, session);
  }

  start(user: string, lessonId: string): N4StudyState {
    return this.#transaction(() => {
      this.#requireEligible(user);
      const now = this.#clock();
      const session = this.#session(user);
      if (session && activeStep(session)) {
        if (session.plan.lessonId === lessonId) return this.#view(user, now, session);
        throw new N4StudyError("请先完成当前学习。");
      }
      const completed = this.#completed(user);
      const lesson = this.#lessons.find(({ id }) => !completed.has(id));
      if (!lesson || lesson.id !== lessonId) throw new N4StudyError("请按顺序学习课程。");
      const questions = Map.groupBy(lesson.questions, ({ cardId }) => cardId);
      const steps: SavedStep[] = lesson.cards.flatMap((card) => [
        { id: randomUUID(), kind: "card", card }, ...(questions.get(card.id) ?? []).map(questionStep),
      ]);
      return this.#save(user, { version: this.#course.version, mode: "lesson", title: lesson.title, lessonId, steps },
        now, newItemsInLesson(lesson));
    });
  }

  review(user: string): N4StudyState {
    return this.#transaction(() => {
      this.#requireEligible(user);
      const now = this.#clock();
      const session = this.#session(user);
      if (session && activeStep(session)) {
        if (session.plan.mode === "review") return this.#view(user, now, session);
        throw new N4StudyError("请先完成当前学习。");
      }
      const steps = this.#dueQuestions(user, now, this.#profileMinutes(user)).map(questionStep);
      if (!steps.length) throw new N4StudyError("当前没有到期的复习题。");
      return this.#save(user, { version: this.#course.version, mode: "review", title: "N4 到期复习", steps }, now);
    });
  }

  #currentQuestion(user: string, { sessionId, stepId }: N4StepRequest) {
    const session = this.#session(user);
    const step = activeStep(session);
    if (!session || session.id !== sessionId || step?.id !== stepId || step.kind !== "question") {
      throw new N4StudyError("题目已更新，请重新打开课程。");
    }
    return { session, question: step.question };
  }

  #feedback(user: string, session: Session, feedback: N4StudyFeedback) {
    this.#database.prepare("UPDATE n4_study_sessions SET feedback = ? WHERE user_id = ?").run(JSON.stringify(feedback), user);
    session.feedback = feedback;
  }

  answer(user: string, input: N4AnswerRequest): N4StudyState {
    return this.#transaction(() => {
      this.#requireEligible(user);
      const now = this.#clock();
      const { session, question } = this.#currentQuestion(user, input);
      if (session.feedback?.correct || session.feedback?.accepted) return this.#view(user, now, session);
      const correct = grade(input.answer, question);
      const written = appendStudyAttempt(this.#database, "n4-study", {
        userId: user, attemptId: `${input.stepId}:${input.attemptId}`, day: studyDay(now), sessionId: session.id,
        lessonId: session.plan.lessonId, contentVersion: session.plan.version, reviewDue: session.plan.mode === "review",
        audioVersions: questionAudio(question).map((ref) => session.plan.audioVersions?.[ref]).filter((hash) => hash !== undefined),
        evidence: { user, ts: now.toISOString(), item: question.item, dim: question.dimension,
          outcome: correct ? "pass" : "fail", evidence: question.evidence === "weak" || session.feedback ? "weak" : "strong",
          modality: "typed", context: `n4-study:${question.id}`, response_ms: input.elapsedMs },
        submission: { kind: question.kind === "choice" ? "choice" : "typed", value: input.answer },
      });
      if (written) this.#feedback(user, session, { correct, message: correct ? question.feedback : "再试一次。" });
      return this.#view(user, now, session);
    });
  }

  reveal(user: string, input: N4StepRequest): N4StudyState {
    return this.#transaction(() => {
      this.#requireEligible(user);
      const now = this.#clock();
      const { session, question } = this.#currentQuestion(user, input);
      if (!session.feedback || session.feedback.correct) throw new N4StudyError("请先尝试作答。");
      if (!session.feedback.accepted) this.#feedback(user, session, { correct: false, message: question.feedback, accepted: question.accepted });
      return this.#view(user, now, session);
    });
  }

  next(user: string, { sessionId, stepId }: N4StepRequest): N4StudyState {
    return this.#transaction(() => {
      this.#requireEligible(user);
      const now = this.#clock();
      const session = this.#session(user);
      const step = activeStep(session);
      if (!session || session.id !== sessionId) throw new N4StudyError("学习步骤已更新，请重新打开课程。");
      if (session.plan.steps[session.cursor - 1]?.id === stepId) return this.#view(user, now, session);
      if (step?.id !== stepId) throw new N4StudyError("学习步骤已更新，请重新打开课程。");
      if (step.kind === "question" && !session.feedback?.correct && !session.feedback?.accepted) {
        throw new N4StudyError("答对本题或查看参考答案后再继续。");
      }
      if (step.kind === "card") this.#database.prepare(`
        INSERT INTO n4_study_exposures (user_id, card_id, seen_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING
      `).run(user, step.card.id, now.toISOString());
      session.cursor++;
      session.feedback = null;
      const { lessonId, steps } = session.plan;
      if (session.cursor === steps.length && lessonId) this.#database.prepare(`
        INSERT INTO n4_study_lessons (user_id, lesson_id, completed_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING
      `).run(user, lessonId, now.toISOString());
      this.#database.prepare("UPDATE n4_study_sessions SET cursor = ?, feedback = NULL WHERE user_id = ?").run(session.cursor, user);
      return this.#view(user, now, session);
    });
  }

  audioReference(user: string, key: string): { reference: string; revision?: string } | null {
    if (!this.isEligible(user)) return null;
    const session = this.#session(user);
    const step = activeStep(session);
    if (!session || !step) return null;
    let reference: string | undefined;
    if (step.kind === "question") {
      reference = key === `${step.id}-question` ? step.question.audio
        : step.question.audioClips?.find((_, index) => key === `${step.id}-clip-${index}`)?.audio;
    } else {
      reference = key === `${step.id}-card` ? step.card.audio
        : step.card.examples.find((_, index) => key === `${step.id}-example-${index}`)?.audio;
    }
    return reference ? { reference, revision: session.plan.audioVersions?.[reference] } : null;
  }
}

let loaded: { course: N4Course; service: N4StudyService } | undefined;

export function getN4StudyService() {
  const pkg = getN4CoursePackage();
  if (!pkg) return null;
  const { course, audio } = pkg;
  if (loaded?.course !== course) {
    const database = getDatabase();
    loaded = { course, service: new N4StudyService(database, course, {
      audioVersions: audio, eligible: (user) =>
        readStartingLevel(database, user) === "N4" || (getN5StudyService()?.hasCompletedCurriculum(user) ?? false),
    }) };
  }
  return loaded.service;
}
