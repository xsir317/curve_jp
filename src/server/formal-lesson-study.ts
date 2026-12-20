import { nasalFeedback } from "../domain/japanese-input.ts";
import { readingFeedback } from "../content/whole-reading.ts";
import { wordHint } from "./consonant-hint.ts";
import { randomInt, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { adaptLessonStudyCourse } from "../content/formal-study.ts";
import { isFormalReviewQuestionEligible, selectFormalReviewChoices } from "../domain/formal-review-evidence.ts";
import { isAdvancedElectiveCard, type FormalStudyCard, type FormalStudyCourse, type FormalStudyLesson, type FormalStudyLevel, type FormalStudyModule,
  type FormalStudyQuestion } from "../domain/formal-study.ts";
import type { CourseCard, N3Course, N4Course, N4Question } from "../domain/n4-study.ts";
import type { N4AnswerRequest, N4StepRequest, N4StudyFeedback, N4StudyState, N4StudyStep } from "../domain/n4-study-session.ts";
import { disabledSupplementalLevels, includesAdvancedElectives, readStartingLevel } from "./accounts.ts";
import { weeklyFormalStudyLimit } from "./formal-study-pacing.ts";
import { formalStudyRemaining, rejectFormalStudyQuota, reserveFormalStudy } from "./formal-study-quota.ts";
import { formalStudyMinutes, FormalStudySchedule, type FormalReviewCandidate, type ScheduledReviewQuestion } from "./formal-study-schedule.ts";
import { readFormalStudyCompletions, readFormalStudyEncounters, readFormalStudySession, recordFormalStudyCompletion,
  recordFormalStudyEncounter, saveFormalStudySession, type FormalStudyScope } from "./formal-study-store.ts";
import { gradeKanaAnswer } from "./kana-study.ts";
import { studyDay } from "./learning-activity.ts";
import { appendFormalStudyDeclaration, appendFormalStudyTiming, appendStudyAttempt, formalStudySource } from "./learner-events.ts";
import { groupedReviewContext } from "./review-groups.ts";
import { mixStudyQuestions, spaceWordPractice, splitStudyGroups } from "./study-groups.ts";

type SavedQuestion = N4Question & Partial<Pick<FormalStudyQuestion,
  "wholeReading" | "level" | "contentVersion" | "lessonId" | "answerMode" | "hint" | "distractors" | "spotCheckFor" | "estimatedSeconds">> &
  Pick<ScheduledReviewQuestion, "consonantHint" | "reviewPreview" | "reviewCostSeconds">;
type SavedStep = { id: string; kind: "card"; card: CourseCard; reviewQuestion?: ScheduledReviewQuestion } |
  { id: string; kind: "question"; question: SavedQuestion };
type Plan = { version: string; mode: "lesson" | "review"; lessonId?: string; title: string; steps: SavedStep[]; spacePractice?: true;
  audioVersions?: Record<string, string>; dailyStop?: number; reviewLevel?: FormalStudyLevel; extraReview?: true; elective?: true };
type Session = { id: string; day: string | null; cursor: number; plan: Plan; feedback: N4StudyFeedback | null };
export type CourseStudyOptions = { clock?: () => Date; eligible?: (user: string) => boolean; audioVersions?: Record<string, string>;
  presentStep?: (level: FormalStudyLevel, version: string, step: N4StudyStep, question?: SavedQuestion) => N4StudyStep };
const teachingCardSeconds = 12;
const electiveLessonSuffix = "-elective";

function partitionAdvancedLessons(course: FormalStudyCourse | undefined) {
  const modules = course?.modules ?? [];
  if (!course || (course.level !== "N1" && course.level !== "N2")) return { modules };
  const electives: FormalStudyLesson[] = [];
  const core = modules.flatMap((module) => {
    const lessons = module.lessons.flatMap((lesson) => {
      const cards = lesson.cards.filter(isAdvancedElectiveCard);
      if (!cards.length) return [lesson];
      const ids = new Set(cards.map(({ id }) => id));
      const id = `${lesson.id}${electiveLessonSuffix}`;
      electives.push({ id, title: `${lesson.title}（选修）`, cards, questions: lesson.questions.filter(({ cardId }) => ids.has(cardId))
        .map((question) => ({ ...question, lessonId: id })) });
      const coreCards = lesson.cards.filter((card) => !ids.has(card.id));
      return coreCards.length ? [{ ...lesson, cards: coreCards, questions: lesson.questions.filter(({ cardId }) => !ids.has(cardId)) }] : [];
    });
    return lessons.length ? [{ ...module, lessons }] : [];
  });
  return { modules: core, elective: electives.length
    ? { id: `${course.level.toLowerCase()}-electives`, title: "选修词汇", lessons: electives }
    : undefined };
}

export class CourseStudyError extends Error {}

export function lockedCourseStudy(): N4StudyState {
  return { phase: "locked", modules: [], due: 0 };
}

function questionStep(question: SavedQuestion): SavedStep {
  const options = selectFormalReviewChoices(question, randomInt)?.slice();
  for (let index = (options?.length ?? 0) - 1; options && index > 0; index--) {
    const other = randomInt(index + 1);
    [options[index], options[other]] = [options[other], options[index]];
  }
  return { id: randomUUID(), kind: "question", question: { ...question, options } };
}

function vocabularyQuestionPriority({ dimension, prompt }: Pick<FormalStudyQuestion, "dimension" | "prompt">) {
  if (dimension === "听辨") return 0;
  return dimension === "产出" || /[_＿]{2,}|[（(]\s+[）)]/u.test(prompt) ? 1 : 2;
}

function cardStep({ prerequisites: _prerequisites, confusable: _confusable, composedOf: _composedOf,
  requiresKatakana: _requiresKatakana, zhRelation: _zhRelation, meaning: _meaning, ...card }: FormalStudyCard): Extract<SavedStep, { kind: "card" }> {
  return { id: randomUUID(), kind: "card", card };
}

function lessonSteps(lesson: FormalStudyLesson): SavedStep[] {
  const questions = Map.groupBy(lesson.questions, ({ cardId }) => cardId);
  const steps: SavedStep[] = [];
  let words: FormalStudyCard[] = [];
  function flushWords() {
    for (const group of splitStudyGroups(words)) {
      const practice = group.flatMap(({ id }) => questions.get(id) ?? []);
      const mixed = mixStudyQuestions(practice, ({ cardId }) => cardId, vocabularyQuestionPriority, group.at(-1)?.id);
      steps.push(...group.map(cardStep), ...mixed.map(questionStep));
    }
    words = [];
  }
  for (const card of lesson.cards) {
    if (card.kind === "vocabulary") {
      words.push(card);
    } else {
      flushWords();
      steps.push(cardStep(card), ...(questions.get(card.id) ?? []).map(questionStep));
    }
  }
  flushWords();
  return steps;
}

function normalizeAnswer(value: string) {
  return value.normalize("NFKC").replace(/[\s、。,.!?]+/gu, "");
}

function grade(answer: string, question: SavedQuestion) {
  if (!answer.trim()) return false;
  if (question.kind === "choice") {
    if (!question.options?.includes(answer)) throw new CourseStudyError("请选择本题的一个选项。");
    return question.accepted.includes(answer);
  }
  if (question.answerMode === "exact") return question.accepted.includes(answer);
  const normalized = normalizeAnswer(answer);
  if (question.kind === "reading" && question.wholeReading && gradeKanaAnswer(question.wholeReading, normalized, false)) return true;
  return question.accepted.some((expected) => {
    const reference = normalizeAnswer(expected);
    return (question.kind === "text" && reference === normalized) || gradeKanaAnswer(reference, normalized, false);
  });
}

function questionAudio({ audio, audioClips = [] }: N4Question) {
  return [audio, ...audioClips.map((clip) => clip.audio)].filter((reference) => reference !== undefined);
}

function stepAudio(step: SavedStep) {
  return step.kind === "card" ? [step.card.audio, ...step.card.examples.map(({ audio }) => audio)] : questionAudio(step.question);
}

function usesLetterOrder({ kind, accepted }: N4Question): boolean {
  // The content builder already stores the arrow and compact forms in saved lessons and reviews.
  return kind === "text" && accepted.some((value) => /^(?:[A-D]→){3}[A-D]$/u.test(value) &&
    new Set(value.split("→")).size === 4 && accepted.includes(value.replaceAll("→", "")));
}

function publicStep(step: SavedStep, session: Session, scope: FormalStudyScope): N4StudyStep {
  const audioUrl = (key: string) => `/api/${scope === "review" ? "formal-review" : "n4-study"}/audio/${key}`;
  const { id } = step;
  if (step.kind === "card") {
    const { cursor, plan } = session;
    const next = cursor + 1;
    const startsPractice = next < (plan.dailyStop ?? plan.steps.length) && plan.steps[next]?.kind === "question";
    return {
      id, kind: "card",
      ...(step.reviewQuestion ? { reviewPreview: true } : declarationTarget(session, step) && { canDeclareMastered: true }),
      ...(startsPractice && { startsPractice: true }),
      card: {
        ...step.card,
        ...(step.card.audio && { audio: audioUrl(`${id}-card`) }),
        examples: step.card.examples.map((example, index) => ({ ...example,
          ...(example.audio && { audio: audioUrl(`${id}-example-${index}`) }),
        })),
      },
    };
  }
  const { id: questionId, kind, prompt, options, audio, audioClips, hint, level } = step.question;
  // N5 的跨级复习快照用重试提示占位，答对或揭晓后不能继续显示它。
  let { feedback } = session;
  if (level === "N5" && feedback?.message === "再试一次。" && (feedback.correct || feedback.accepted)) {
    feedback = { ...feedback, message: feedback.correct ? readingFeedback(step.question) : "请对照参考答案。" };
  }
  return { id, kind: "question", question: { id: questionId, kind, prompt, options,
    ...(usesLetterOrder(step.question) ? { inputFormat: "letter-order" }
      : kind === "text" && step.question.dimension === "产出" && { targetExpression: true }),
    ...(scope === "review" && { level, hint }),
    ...(audio && { audio: audioUrl(`${id}-question`) }),
    ...(audioClips && { audioClips: audioClips.map(({ role }, index) => ({ role, audio: audioUrl(`${id}-clip-${index}`) })) }),
  }, ...(feedback && { feedback }) };
}

function activeStep(session: Session | undefined) {
  return session?.plan.steps[session.cursor];
}

function pausedLesson(session: Session | undefined): boolean {
  return session?.plan.dailyStop !== undefined && session.cursor >= session.plan.dailyStop && Boolean(activeStep(session));
}

function stepSeconds(step: SavedStep) {
  return step.kind === "card" ? teachingCardSeconds : step.question.estimatedSeconds ?? 30;
}

function declarationTarget(session: Session, step: SavedStep) {
  if (step.kind !== "card" || step.card.kind === "contrast" || step.card.kind === "scene") return undefined;
  const next = session.plan.steps.slice(session.cursor + 1).find((entry) =>
    entry.kind === "question" && entry.question.cardId === step.card.id);
  return step.card.pointIds?.[0] ?? (next?.kind === "question" ? next.question.item : undefined);
}

function newItemsInLesson(lesson: FormalStudyLesson): number {
  return lesson.cards.filter(({ kind }) => kind === "vocabulary" || kind === "grammar" || kind === "kanji").length;
}

function isNewTarget(step: SavedStep) {
  return step.kind === "card" && (step.card.kind === "vocabulary" || step.card.kind === "grammar" || step.card.kind === "kanji");
}

export class CourseStudyService {
  readonly #database: DatabaseSync;
  readonly #scope: FormalStudyScope;
  readonly #course?: FormalStudyCourse;
  readonly #modules: FormalStudyModule[];
  readonly #lessons: FormalStudyLesson[];
  readonly #elective?: FormalStudyModule;
  readonly #electiveCards: ReadonlySet<string>;
  readonly #questions: FormalStudyQuestion[];
  readonly #cards: ReadonlyMap<string, FormalStudyCard>;
  readonly #importance: ReadonlyMap<string, CourseCard["importance"]>;
  readonly #clock: () => Date;
  readonly #eligible: (user: string) => boolean;
  readonly #presentStep?: CourseStudyOptions["presentStep"];
  #schedule: FormalStudySchedule;

  constructor(database: DatabaseSync, scope: FormalStudyScope, course?: FormalStudyCourse | N4Course | N3Course,
    options: CourseStudyOptions = {}) {
    this.#database = database;
    this.#scope = scope;
    if (scope !== "review" && course) {
      this.#course = "level" in course ? course : adaptLessonStudyCourse(scope, course, options.audioVersions);
    }
    const { modules, elective } = partitionAdvancedLessons(this.#course);
    this.#modules = modules;
    this.#lessons = modules.flatMap(({ lessons }) => lessons);
    this.#elective = elective;
    this.#electiveCards = new Set(elective?.lessons.flatMap(({ cards }) => cards.map(({ id }) => id)));
    const allLessons = [...this.#lessons, ...(elective?.lessons ?? [])];
    this.#questions = allLessons.flatMap(({ questions }) => questions).filter(({ evidence }) => evidence !== "weak");
    this.#cards = new Map(allLessons.flatMap(({ cards }) => cards.map((card) => [card.id, card] as const)));
    this.#importance = new Map(allLessons.flatMap(({ cards }) => cards.map(({ id, importance }) => [id, importance] as const)));
    this.#clock = options.clock ?? (() => new Date());
    this.#eligible = options.eligible ?? (() => true);
    this.#presentStep = options.presentStep;
    this.#schedule = new FormalStudySchedule(database, (user) => this.reviewCandidates(user));
  }

  useSchedule(schedule: FormalStudySchedule) {
    this.#schedule = schedule;
  }

  reviewCandidates(user: string): FormalReviewCandidate[] {
    if (this.#scope === "review" || !this.isEligible(user)) return [];
    const seen = readFormalStudyEncounters(this.#database, user, this.#scope);
    if (!seen.size) return [];
    const includeElectives = this.#electivesEnabled(user);
    const pending = new Set([this.#storedSession(user), includeElectives ? this.#storedSession(user, true) : undefined]
      .flatMap((session) => session?.plan.mode === "lesson"
        ? session.plan.steps.slice(session.cursor).flatMap((step) => step.kind === "question" ? [step.question.id] : []) : []));
    return this.#questions.filter(({ id, cardId }) => seen.has(cardId) && !pending.has(id) &&
      (includeElectives || !this.#electiveCards.has(cardId)))
      .map((question) => ({ question, introduced: true, card: this.#cards.get(question.cardId), importance: this.#importance.get(question.cardId) }));
  }

  audioVersion(reference: string) {
    return this.#course?.audioVersions[reference];
  }

  hasCompletedCurriculum(user: string) {
    if (!this.#lessons.length) return false;
    const completed = this.#completed(user);
    return this.#lessons.every(({ id }) => completed.has(id));
  }

  isEligible(user: string): boolean {
    return (this.#scope === "review" || !disabledSupplementalLevels(this.#database, user).has(this.#scope)) && this.#eligible(user);
  }

  #requireEligible(user: string) {
    if (!this.isEligible(user)) throw new CourseStudyError(this.#scope === "N4"
      ? "完成 N5 正式日课后，可以开始 N4 课程。" : "当前无法开始学习。");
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

  #electivesEnabled(user: string) {
    return Boolean(this.#elective && includesAdvancedElectives(this.#database, user));
  }

  #storedSession(user: string, elective = false): Session | undefined {
    const row = readFormalStudySession(this.#database, user, this.#scope, elective);
    if (!row) return;
    const session: Session = { ...row, plan: JSON.parse(row.plan), feedback: row.feedback ? JSON.parse(row.feedback) : null };
    if (session.plan.mode === "review") {
      const disabled = disabledSupplementalLevels(this.#database, user);
      const prior = session.plan.steps[session.cursor];
      session.plan.steps = session.plan.steps.filter((step, index) => {
        const level = step.kind === "card" ? step.reviewQuestion?.level : step.question.level;
        return index < session.cursor || level === undefined || !disabled.has(level);
      });
      if (session.plan.steps[session.cursor] !== prior) session.feedback = null;
    }
    return session;
  }

  #session(user: string, sessionId?: string): Session | undefined {
    const core = this.#storedSession(user);
    if (sessionId ? core?.id === sessionId : activeStep(core)) return core;
    if (activeStep(core)) return;
    const elective = this.#electivesEnabled(user) ? this.#storedSession(user, true) : undefined;
    if (sessionId) return elective?.id === sessionId ? elective : undefined;
    return activeStep(elective) ? elective : core ?? elective;
  }

  #completed(user: string, includeElectives = false) {
    if (this.#scope === "review") return new Set<string>();
    const done = readFormalStudyCompletions(this.#database, user, this.#scope);
    if (includeElectives && this.#elective) {
      const prior = this.#elective.lessons.filter(({ id }) => !done.has(id) && done.has(id.slice(0, -electiveLessonSuffix.length)));
      if (prior.length) {
        const seen = readFormalStudyEncounters(this.#database, user, this.#scope);
        for (const { id, cards } of prior) if (cards.every((card) => seen.has(card.id))) done.add(id);
      }
    }
    return done;
  }

  #nextLesson(completed: Set<string>, includeElectives: boolean) {
    return this.#lessons.find(({ id }) => !completed.has(id)) ?? (includeElectives
      ? this.#elective?.lessons.find(({ id }) => !completed.has(id)) : undefined);
  }

  #displayStep(session: Session, current: SavedStep) {
    const display = publicStep(current, session, this.#scope);
    const question = current.kind === "question" ? current.question : undefined;
    if (display.kind === "question" && display.question.targetExpression && question) {
      const hint = question.consonantHint ?? wordHint(this.#cards.get(question.cardId), question.accepted);
      if (hint) display.question.consonantHint = hint;
    }
    const source = current.kind === "card" ? current.reviewQuestion : question;
    const level = source?.level ?? this.#scope;
    const version = source?.contentVersion ?? session.plan.version;
    return level !== "review" ? this.#presentStep?.(level, version, display, question) ?? display : display;
  }

  #newStudy(user: string, now: Date, newSeconds: number, session: Session | undefined,
    nextLesson: FormalStudyLesson | undefined): N4StudyState["newStudy"] {
    const paused = pausedLesson(session);
    if (!nextLesson && !paused) return;
    const nextStep = paused ? activeStep(session) : nextLesson && lessonSteps(nextLesson)[0];
    const remaining = nextStep ? this.#remainingNew(user, now) : 0;
    const timeAvailable = (!paused || session?.day !== studyDay(now)) && newSeconds >= (nextStep ? stepSeconds(nextStep) : teachingCardSeconds)
      && (!nextStep || !isNewTarget(nextStep) || remaining > 0);
    return { remaining, nextLessonSize: paused ? 0 : Math.min(remaining, newItemsInLesson(nextLesson!)),
      ...(paused && { continuing: true }), ...(!timeAvailable && { timeAvailable: false }) };
  }

  todayAvailability(user: string, now: Date, newSeconds: number) {
    const session = this.#session(user);
    if (activeStep(session) && !pausedLesson(session)) {
      return { lessonInProgress: session?.plan.mode === "lesson", reviewInProgress: session?.plan.mode === "review" };
    }
    const electives = this.#electivesEnabled(user);
    const nextLesson = this.#nextLesson(this.#completed(user, electives), electives);
    const newStudy = this.#newStudy(user, now, newSeconds, session, nextLesson);
    const available = Boolean(newStudy && newStudy.timeAvailable !== false);
    return { newStudyAvailable: available && !newStudy?.continuing, lessonInProgress: available && newStudy?.continuing };
  }

  #view(user: string, now: Date, session = this.#session(user)): N4StudyState {
    const includeElectives = this.#electivesEnabled(user);
    const completed = this.#completed(user, includeElectives);
    const nextLesson = this.#nextLesson(completed, includeElectives);
    const paused = pausedLesson(session);
    const current = paused ? undefined : activeStep(session);
    const shown = includeElectives && this.#elective ? [...this.#modules, this.#elective] : this.#modules;
    const modules: N4StudyState["modules"] = shown.map((module) => ({ id: module.id, title: module.title,
      ...(module === this.#elective && { elective: true as const }),
      lessons: module.lessons.map(({ id, title }) => ({ id, title,
        status: current && session?.plan.lessonId === id ? "active" : paused && session?.plan.lessonId === id ? "ready" :
          completed.has(id) ? "done" : !paused && id === nextLesson?.id ? "ready" : "locked",
      })),
    }));
    if (session && current) {
      const { id, plan, cursor } = session;
      const step = this.#displayStep(session, current);
      return { phase: "active", modules, due: 0,
        session: { id, mode: plan.mode, lessonId: plan.lessonId, title: plan.title, cursor, total: plan.steps.length, step },
      };
    }
    const daily = this.#schedule.preview(user, now, this.#scope === "review" ? undefined : this.#scope);
    const newStudy = this.#newStudy(user, now, daily.newSeconds, session, nextLesson);
    return { phase: nextLesson || paused || daily.available ? "ready" : "done", modules, due: daily.available,
      ...(this.#scope === "review" && { outstandingDue: daily.due, lowImportanceDue: daily.lowImportanceDue,
        ...(daily.completedToday && { reviewCompletedToday: true }),
        ...(daily.extraAvailable && { extraReviewAvailable: true }) }),
      ...(newStudy && { newStudy }) };
  }

  view(user: string): N4StudyState {
    return this.isEligible(user) ? this.#view(user, this.#clock()) : lockedCourseStudy();
  }

  isLessonPaused(user: string) {
    return pausedLesson(this.#session(user));
  }

  hasReviewSession(user: string, level?: FormalStudyLevel, sessionId?: string) {
    const session = this.#session(user);
    return Boolean(session?.plan.mode === "review" && (!level || session.plan.reviewLevel === level) &&
      (sessionId ? session.id === sessionId : activeStep(session)));
  }

  currentReportTarget(user: string, { sessionId, stepId }: N4StepRequest) {
    if (!this.isEligible(user)) return;
    const session = this.#session(user, sessionId);
    const step = activeStep(session);
    if (!session || session.id !== sessionId || step?.id !== stepId || pausedLesson(session)) return;
    const question = step.kind === "question" ? step.question : undefined;
    const source = step.kind === "card" ? step.reviewQuestion : step.question;
    const level = source?.level ?? (this.#scope === "review" ? session.plan.reviewLevel : this.#scope);
    if (!level) return;
    const contentVersion = source?.contentVersion ?? (this.#scope === "review" ? undefined : session.plan.version);
    return {
      level,
      contentVersion,
      lessonId: session.plan.lessonId ?? source?.lessonId,
      cardId: step.kind === "card" ? step.card.id : step.question.cardId,
      questionId: question?.id,
      acceptsInput: step.kind === "question",
      context: { step: this.#displayStep(session, step), contentVersion },
    };
  }

  #persist(user: string, session: Session) {
    saveFormalStudySession(this.#database, user, this.#scope, { ...session, plan: JSON.stringify(session.plan),
      feedback: session.feedback ? JSON.stringify(session.feedback) : null }, session.plan.elective);
  }

  #save(user: string, plan: Plan, now: Date) {
    if (this.#course && plan.mode === "lesson") {
      const references = plan.steps.flatMap(stepAudio);
      plan.audioVersions = Object.fromEntries(references.flatMap((reference) => {
        const revision = reference && this.audioVersion(reference);
        return reference && revision ? [[reference, revision]] : [];
      }));
    }
    const session: Session = { id: randomUUID(), day: studyDay(now), plan, cursor: 0, feedback: null };
    if (plan.mode === "lesson") this.#reserveLessonSlice(user, now, session);
    this.#persist(user, session);
    return this.#view(user, now, session);
  }

  #remainingNew(user: string, now: Date) {
    const start = readStartingLevel(this.#database, user);
    const level = start && start !== "beginner" ? start : this.#scope;
    if (level === "review") return 0;
    const limit = weeklyFormalStudyLimit(this.#database, user, level, now, formalStudyMinutes(this.#database, user));
    return formalStudyRemaining(this.#database, user, now, limit);
  }

  #reserveLessonSlice(user: string, now: Date, session: Session) {
    const day = studyDay(now);
    if (pausedLesson(session) && session.day === day) throw new CourseStudyError("今天的学习时间已安排，明天可以续做这节课。");
    const { newSeconds } = this.#schedule.preview(user, now);
    let remaining = newSeconds;
    const targetLimit = this.#remainingNew(user, now);
    if (targetLimit === 0 && isNewTarget(session.plan.steps[session.cursor])) rejectFormalStudyQuota(now);
    let newTargets = 0;
    let end = session.cursor;
    while (end < session.plan.steps.length) {
      const step = session.plan.steps[end];
      const cost = stepSeconds(step);
      const newTarget = isNewTarget(step);
      if (cost > remaining || (newTarget && newTargets === targetLimit)) break;
      remaining -= cost;
      newTargets += Number(newTarget);
      end++;
    }
    if (end === session.cursor) throw new CourseStudyError("今日剩余时间或新学额度不足，可以先做已安排的复习。");
    if (newTargets && this.#scope !== "review") {
      reserveFormalStudy(this.#database, { user, now, level: this.#scope, sessionId: `${session.id}:${day}`, count: newTargets });
    }
    if (session.plan.spacePractice) {
      spaceWordPractice(session.plan.steps, (step) => {
        const cardId = step.kind === "card" ? step.card.id : step.question.cardId;
        if (this.#cards.get(cardId)?.kind !== "vocabulary") return;
        const question = step.kind === "question" ? step.question : undefined;
        return { cardId, seconds: stepSeconds(step), question,
          canDelay: question && !question.evidence && !question.audio && !question.audioClips?.length &&
            (question.dimension === "读音" || question.dimension === "知义") && vocabularyQuestionPriority(question) === 2 };
      }, session.cursor, end);
    }
    this.#schedule.reserveNew(user, now, newSeconds - remaining);
    session.day = day;
    session.plan.dailyStop = end;
  }

  start(user: string, lessonId: string): N4StudyState {
    return this.#transaction(() => {
      this.#requireEligible(user);
      const now = this.#clock();
      const session = this.#session(user);
      if (session && activeStep(session)) {
        if (session.plan.lessonId !== lessonId) throw new CourseStudyError("请先完成当前学习。");
        if (pausedLesson(session)) {
          this.#reserveLessonSlice(user, now, session);
          this.#persist(user, session);
        }
        return this.#view(user, now, session);
      }
      const includeElectives = this.#electivesEnabled(user);
      const completed = this.#completed(user, includeElectives);
      const lesson = this.#nextLesson(completed, includeElectives);
      if (!this.#course || !lesson || lesson.id !== lessonId) throw new CourseStudyError("请按顺序学习课程。");
      const steps = lessonSteps(lesson);
      return this.#save(user, { version: this.#course.version, mode: "lesson", title: lesson.title, lessonId, steps, spacePractice: true,
        ...(this.#elective?.lessons.includes(lesson) && { elective: true }) },
        now);
    });
  }

  review(user: string, extra = false, level?: FormalStudyLevel): N4StudyState {
    return this.#transaction(() => {
      this.#requireEligible(user);
      const now = this.#clock();
      const session = this.#session(user);
      if (session && activeStep(session)) {
        if (session.plan.mode === "review") {
          if (!level || session.plan.reviewLevel === level) return this.#view(user, now, session);
          throw new CourseStudyError("请在今日复习中完成已开始的复习。");
        }
        throw new CourseStudyError("请先完成当前学习。");
      }
      const extraReview = extra && this.#scope === "review" && !level;
      const questions = extraReview ? this.#schedule.takeExtraReview(user, now)
        : this.#schedule.takeReview(user, now, this.#scope === "review" ? level : this.#scope);
      if (!questions.length) throw new CourseStudyError("当前没有到期的复习题。");
      const steps = this.#reviewSteps(user, questions);
      const audioVersions = Object.fromEntries(steps.flatMap((step) => {
        const level = step.kind === "card" ? step.reviewQuestion?.level : step.question.level;
        return stepAudio(step).flatMap((ref) => {
          const revision = ref && ((level && this.#schedule.audioVersion(level, ref)) ?? this.audioVersion(ref));
          return revision ? [[ref, revision]] : [];
        });
      }));
      return this.#save(user, { version: this.#course?.version ?? "formal-review", mode: "review",
        title: extraReview ? "再练一组" : this.#scope === "review" && !level ? "今日复习" : `${level ?? this.#scope} 到期复习`,
        ...(level && { reviewLevel: level }), ...(extraReview && { extraReview: true }), steps, audioVersions }, now);
    });
  }

  #reviewSteps(user: string, questions: ScheduledReviewQuestion[]): SavedStep[] {
    const steps: SavedStep[] = [];
    const guided: { question: ScheduledReviewQuestion; card: FormalStudyCard }[] = [];
    const cardsByQuestion = this.#schedule.reviewCards(user, questions);
    for (const question of questions) {
      const card = cardsByQuestion.get(question);
      if (card) guided.push({ question, card });
      else steps.push(questionStep({ ...question, reviewPreview: undefined }));
    }
    const items = [...Map.groupBy(guided, ({ question }) => question.item).values()];
    for (const group of splitStudyGroups(items)) {
      const entries = group.flat();
      const cards = Map.groupBy(entries, ({ card, question }) => `${question.level}:${card.id}`);
      for (const [{ question, card }] of cards.values()) {
        steps.push({ ...cardStep(card), reviewQuestion: question });
      }
      const previousItem = [...cards.values()].at(-1)?.[0].question.item;
      const mixed = mixStudyQuestions(entries, ({ question }) => question.item,
        ({ question }) => vocabularyQuestionPriority(question), previousItem);
      steps.push(...mixed.map(({ question }) => questionStep({ ...question, evidence: "weak" })));
    }
    return steps;
  }

  #currentQuestion(user: string, { sessionId, stepId }: N4StepRequest) {
    const session = this.#session(user, sessionId);
    const step = activeStep(session);
    if (!session || session.id !== sessionId || step?.id !== stepId || step.kind !== "question" || pausedLesson(session)) {
      throw new CourseStudyError("题目已更新，请重新打开课程。");
    }
    return { session, step };
  }

  #feedback(user: string, session: Session, feedback: N4StudyFeedback) {
    session.feedback = feedback;
    this.#persist(user, session);
  }

  answer(user: string, input: N4AnswerRequest): N4StudyState {
    return this.#transaction(() => {
      this.#requireEligible(user);
      const now = this.#clock();
      const { session, step } = this.#currentQuestion(user, input);
      if (session.feedback?.correct || session.feedback?.accepted) return this.#view(user, now, session);
      const { question } = step;
      let answer = input.answer;
      if (this.#presentStep && question.kind === "choice" && answer.trim() && question.options && !question.options.includes(answer)) {
        const shown = this.#displayStep(session, step);
        const index = shown.kind === "question" ? shown.question.options?.indexOf(answer) ?? -1 : -1;
        answer = question.options[index] ?? answer;
      }
      const correct = grade(answer, question);
      const level = question.level ?? this.#scope;
      if (level === "review") throw new CourseStudyError("本题缺少课程来源。");
      const source = formalStudySource(level);
      const written = appendStudyAttempt(this.#database, source, {
        userId: user, attemptId: `${input.stepId}:${input.attemptId}`, day: studyDay(now), sessionId: session.id,
        lessonId: session.plan.lessonId, contentVersion: question.contentVersion ?? session.plan.version, questionId: question.id, timing: input.timing,
        reviewDue: session.plan.mode === "review",
        audioVersions: questionAudio(question).map((ref) => session.plan.audioVersions?.[ref]).filter((hash) => hash !== undefined),
        evidence: { user, ts: now.toISOString(), item: question.item, dim: question.dimension,
          outcome: correct ? "pass" : "fail", evidence: question.reviewPreview || question.evidence === "weak" || session.feedback ||
            !isFormalReviewQuestionEligible(question) ? "weak" : "strong",
          modality: "typed", context: question.reviewPreview ? groupedReviewContext : `${source}:${question.id}`, response_ms: input.elapsedMs,
          ...(question.spotCheckFor && { spot_check_for: question.spotCheckFor }) },
        submission: { kind: question.kind === "choice" ? "choice" : "typed", value: input.answer },
      });
      if (written) {
        if (session.plan.mode === "review") this.#schedule.recordCarriedReview(user, now, question, session.plan.extraReview);
        let message = correct ? question.feedback : "再试一次。";
        if (correct && question.kind !== "choice" && question.answerMode !== "exact") {
          const readings = [...question.accepted, ...(question.wholeReading ? [question.wholeReading] : [])];
          const explanation = message === "再试一次。" ? readingFeedback(question) : message;
          message = nasalFeedback(answer, readings, explanation);
        }
        this.#feedback(user, session, { correct, message });
      }
      return this.#view(user, now, session);
    });
  }

  reveal(user: string, input: N4StepRequest): N4StudyState {
    return this.#transaction(() => {
      this.#requireEligible(user);
      const now = this.#clock();
      const { session, step } = this.#currentQuestion(user, input);
      const { question } = step;
      if (!session.feedback || session.feedback.correct) throw new CourseStudyError("请先尝试作答。");
      if (!session.feedback.accepted) {
        this.#recordTime(user, now, session, step, "reveal", input.foregroundMs);
        this.#feedback(user, session, { correct: false, message: question.feedback, accepted: question.accepted });
      }
      return this.#view(user, now, session);
    });
  }

  next(user: string, { sessionId, stepId, foregroundMs }: N4StepRequest): N4StudyState {
    return this.#transaction(() => {
      this.#requireEligible(user);
      const now = this.#clock();
      const session = this.#session(user, sessionId);
      const step = activeStep(session);
      if (!session || session.id !== sessionId) throw new CourseStudyError("学习步骤已更新，请重新打开课程。");
      if (session.plan.steps[session.cursor - 1]?.id === stepId) return this.#view(user, now, session);
      if (step?.id !== stepId || pausedLesson(session)) throw new CourseStudyError("学习步骤已更新，请重新打开课程。");
      if (step.kind === "question" && !session.feedback?.correct && !session.feedback?.accepted) {
        throw new CourseStudyError("答对本题或查看参考答案后再继续。");
      }
      this.#recordTime(user, now, session, step, "next", foregroundMs);
      return this.#advance(user, now, session, step);
    });
  }

  #recordTime(userId: string, now: Date, session: Session, step: SavedStep,
    action: "next" | "reveal" | "declare", foregroundMs?: number) {
    const source = step.kind === "card" ? step.reviewQuestion : step.question;
    const level = source?.level ?? this.#scope;
    if (level === "review") return;
    const { mode, lessonId, version } = session.plan;
    appendFormalStudyTiming(this.#database, { userId, level, sessionId: session.id, stepId: step.id, action, mode,
      lessonId: lessonId ?? source?.lessonId, contentVersion: source?.contentVersion ?? version, occurredAt: now.toISOString(),
      phase: step.kind === "question" ? "feedback" : mode === "review" ? "review-preview" : "teaching", foregroundMs,
      ...(mode === "lesson" && isNewTarget(step) && { newTarget: true }) });
  }

  #advance(user: string, now: Date, session: Session, step: SavedStep) {
    const { lessonId, steps, version: contentVersion } = session.plan;
    if (session.plan.mode === "review" && step.kind === "card" && step.reviewQuestion) {
      this.#schedule.recordCarriedReview(user, now, step.reviewQuestion, session.plan.extraReview);
    }
    if (this.#scope !== "review" && session.plan.mode === "lesson") {
      const milestone = { userId: user, level: this.#scope, occurredAt: now.toISOString(), sessionId: session.id, contentVersion, lessonId };
      if (step.kind === "card") recordFormalStudyEncounter(this.#database, { ...milestone, targetId: step.card.id });
      if (session.cursor + 1 === steps.length && lessonId) {
        recordFormalStudyCompletion(this.#database, { ...milestone, targetId: lessonId });
      }
    }
    session.cursor++;
    session.feedback = null;
    this.#persist(user, session);
    return this.#view(user, now, session);
  }

  declareMastered(user: string, { sessionId, stepId, foregroundMs }: N4StepRequest): N4StudyState {
    return this.#transaction(() => {
      this.#requireEligible(user);
      const now = this.#clock();
      const session = this.#session(user, sessionId);
      if (session?.id === sessionId && session.plan.steps[session.cursor - 1]?.id === stepId) return this.#view(user, now, session);
      const step = activeStep(session);
      if (!session || session.id !== sessionId || step?.id !== stepId || step.kind !== "card" || session.plan.mode !== "lesson" ||
        this.#scope === "review" || pausedLesson(session)) {
        throw new CourseStudyError("请在当前教学卡上声明已掌握。");
      }
      const item = declarationTarget(session, step);
      if (!item) throw new CourseStudyError("当前卡片暂不支持掌握声明。");
      appendFormalStudyDeclaration(this.#database, { userId: user, item, level: this.#scope, occurredAt: now.toISOString(),
        contentVersion: session.plan.version });
      const removed = (entry: SavedStep, index: number) => index > session.cursor && entry.kind === "question" &&
        entry.question.cardId === step.card.id && entry.question.item === item;
      if (session.plan.dailyStop !== undefined) {
        session.plan.dailyStop -= session.plan.steps.slice(0, session.plan.dailyStop).filter(removed).length;
      }
      session.plan.steps = session.plan.steps.filter((entry, index) => !removed(entry, index));
      this.#recordTime(user, now, session, step, "declare", foregroundMs);
      return this.#advance(user, now, session, step);
    });
  }

  audioReference(user: string, key: string): { reference: string; revision?: string; level?: FormalStudyQuestion["level"] } | null {
    if (!this.isEligible(user)) return null;
    const session = this.#session(user);
    const step = activeStep(session);
    if (!session || !step || pausedLesson(session)) return null;
    let reference: string | undefined;
    if (step.kind === "question") {
      reference = key === `${step.id}-question` ? step.question.audio
        : step.question.audioClips?.find((_, index) => key === `${step.id}-clip-${index}`)?.audio;
    } else {
      reference = key === `${step.id}-card` ? step.card.audio
        : step.card.examples.find((_, index) => key === `${step.id}-example-${index}`)?.audio;
    }
    const level = this.#scope === "review" ? (step.kind === "card" ? step.reviewQuestion?.level : step.question.level) : undefined;
    return reference ? { reference, revision: session.plan.audioVersions?.[reference], ...(level && { level }) } : null;
  }
}
