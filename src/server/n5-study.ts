import { nasalFeedback } from "../domain/japanese-input.ts";
import { readingFeedback } from "../content/whole-reading.ts";
import { wordHint } from "./consonant-hint.ts";
import { randomInt, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { MASTERY_DIMENSIONS_BY_TYPE, type MasteryDimension } from "../domain/content.ts";
import type { LearnerEvent } from "../domain/learner.ts";
import type { N5StudyAnswer, N5StudyNext, N5StudyState, N5StudyStep } from "../domain/n5-study.ts";
import { loadContent, type ContentCatalog } from "../content/load.ts";
import { adaptN5StudyCourse, n5DailyLessonId } from "../content/formal-study.ts";
import { loadN5StudyCurriculum } from "../content/n5-study-curriculum.ts";
import { mountedN5Manifest } from "../content/n5-mounted-content.ts";
import { trialContentEnabled } from "../content/release-scope.ts";
import type { FormalStudyCard, FormalStudyQuestion } from "../domain/formal-study.ts";
import { startsAtOrAbove } from "../domain/learning-start.ts";
import { disabledSupplementalLevels, readStartingLevel } from "./accounts.ts";
import { audioAssetId } from "./audio-asset.ts";
import { getDatabase } from "./database.ts";
import { weeklyFormalStudyLimit } from "./formal-study-pacing.ts";
import { formalStudyRemaining, reserveFormalStudy } from "./formal-study-quota.ts";
import { formalStudyMinutes, FormalStudySchedule, type FormalReviewCandidate, type ScheduledReviewQuestion } from "./formal-study-schedule.ts";
import { readFormalStudyEncounters, readFormalStudySession, recordFormalStudyCompletion,
  recordFormalStudyEncounter, saveFormalStudySession } from "./formal-study-store.ts";
import { gradeKanaAnswer } from "./kana-study.ts";
import { katakanaEligible } from "./katakana-content.ts";
import { studyDay } from "./learning-activity.ts";
import { appendFormalStudyDeclaration, appendFormalStudyTiming, appendStudyAttempt, readKanaExitTargets, readLearnerEvidence, readLearnerMilestoneTargets } from "./learner-events.ts";
import { isMastered, replayMastery } from "./mastery.ts";
import { groupedReviewContext } from "./review-groups.ts";
import { mixStudyQuestions, spaceWordPractice, splitStudyGroups } from "./study-groups.ts";
import { planStudyDay, type StudyPlanStep, type StudyTarget } from "./study-planner.ts";
import { replayDeclarations } from "./starter-mastery.ts";

type Course = ReturnType<typeof loadN5StudyCurriculum>;
type Feedback = NonNullable<N5StudyStep["feedback"]>;
type Grading = {
  item: string;
  dimension: MasteryDimension;
  accepted: string[];
  wholeReading?: string;
  answerMode: FormalStudyQuestion["answerMode"];
  questionId?: string;
  spotCheckFor?: string;
  reviewPreview?: true;
  estimatedSeconds?: number;
};
type SavedStep = { step: N5StudyStep; grading?: Grading; cardId?: string; reviewPreviewItem?: string };
type SavedPlan = { estimatedSeconds: number; version?: string; steps: SavedStep[] };
type Session = { id: string; day: string; cursor: number; plan: SavedPlan; feedback: Feedback | null };
type Options = { clock?: () => Date; eligible?: (user: string) => boolean; katakanaPassed?: (user: string) => boolean; version?: string };
type StudyEvidence = { events: LearnerEvent[]; mastery: ReturnType<typeof replayMastery> };

export class N5StudyError extends Error {}

export function startsAtFormalN5(database: DatabaseSync, user: string) {
  return startsAtOrAbove(readStartingLevel(database, user), "N5");
}

const practiceTitles: Record<MasteryDimension, string> = {
  认读: "认读练习", 知义: "词义理解", 读音: "读音练习", 听辨: "听辨练习",
  理解: "语法理解", 接续: "语法接续", 产出: "表达练习",
};

function questionStep(kind: "review" | "practice", question: ScheduledReviewQuestion): SavedStep {
  const id = randomUUID();
  const labels = question.options ?? [];
  const options = labels.map((label) => ({ id: randomUUID(), label }));
  const start = options.length > 1 ? randomInt(options.length) : 0;
  const accepted = question.kind === "choice" ? options.filter(({ label }) => question.accepted.includes(label)).map((option) => option.id)
    : question.accepted;
  if (!accepted.length) throw new Error(`N5 练习没有可作答的答案 ${question.item} ${question.dimension}`);
  const audio = question.audio && (question.audio.startsWith("/") ? question.audio : "/" + question.audio);
  return {
    step: { id, kind, title: practiceTitles[question.dimension], question: {
      id, kind: question.kind === "choice" ? "choice" : "input", prompt: question.prompt,
      ...(question.hint && { hint: question.hint }),
      ...(audio && { audio }), ...(options.length && { options: options.slice(start).concat(options.slice(0, start)) }),
    } },
    grading: { item: question.item, dimension: question.dimension, accepted, answerMode: question.answerMode, questionId: question.id,
      wholeReading: question.wholeReading, spotCheckFor: question.spotCheckFor, ...(question.reviewPreview && { reviewPreview: true }),
      ...(kind === "review" && { estimatedSeconds: question.reviewCostSeconds ?? question.estimatedSeconds }) },
  };
}

function cardStep({ id, title, explanation, examples, reading, meaning, audio }: FormalStudyCard, reviewPreviewItem?: string): SavedStep {
  return {
    ...(reviewPreviewItem ? { reviewPreviewItem } : { cardId: id }),
    step: { id: randomUUID(), kind: "learn", title, explanation, reading, meaning, audio,
      examples: examples.map(({ meaning: translation, ...example }) => ({ ...example, translation })),
      ...(reviewPreviewItem && { reviewPreview: true }) },
  };
}

function questionPriority({ dimension }: FormalStudyQuestion) {
  if (dimension === "听辨") return 0;
  return dimension === "产出" ? 1 : 2;
}

function grade(input: string, question: NonNullable<N5StudyStep["question"]>, { accepted, answerMode, wholeReading }: Grading) {
  if (!input.trim()) return false;
  if (question.kind === "choice" && !question.options?.some(({ id }) => id === input)) {
    throw new N5StudyError("请选择本题的一个选项。");
  }
  const normalize = (value: string) => value.normalize("NFKC").replace(/[\s、。,.!?]+/gu, "");
  if (answerMode === "kana" && wholeReading && gradeKanaAnswer(wholeReading, normalize(input), false)) return true;
  return accepted.some((expected) => {
    if (answerMode === "kana") return gradeKanaAnswer(normalize(expected), normalize(input), false);
    if (answerMode === "japanese") return normalize(input) === normalize(expected) ||
      gradeKanaAnswer(normalize(expected), normalize(input), false);
    return input === expected;
  });
}

function countCoveredTargets(targets: readonly StudyTarget[], events: readonly LearnerEvent[], user: string, now: Date) {
  const asOf = now.getTime();
  const declared = new Set<string>();
  const passed = new Map<string, Set<MasteryDimension>>();
  for (const event of events) {
    if (event.user !== user || !("item" in event) || Date.parse(event.ts) > asOf) continue;
    if ("kind" in event) {
      if (event.kind === "declare_mastered") declared.add(event.item);
    } else if (event.outcome === "pass" && event.evidence === "strong") {
      const dimensions = passed.get(event.item) ?? new Set<MasteryDimension>();
      dimensions.add(event.dim);
      passed.set(event.item, dimensions);
    }
  }
  return targets.filter(({ id, dimensions }) => declared.has(id) ||
    (dimensions.length && dimensions.every((dimension) => passed.get(id)?.has(dimension)))).length;
}

export class N5StudyService {
  readonly #database: DatabaseSync;
  readonly #catalog: ContentCatalog;
  readonly #course: Course;
  readonly #clock: () => Date;
  readonly #eligible: (user: string) => boolean;
  readonly #katakanaPassed: (user: string) => boolean;
  readonly #requiresKatakana: boolean;
  readonly #units: ReadonlyMap<string, { card: FormalStudyCard; questions: FormalStudyQuestion[] }>;
  readonly #version: string;
  readonly #targets: StudyTarget[];
  readonly #prerequisiteTargets: { id: string; dimensions: readonly MasteryDimension[] }[];
  #lastPlan?: { id: string; serialized: string; plan: SavedPlan };
  #lastGraduate?: string;
  #schedule: FormalStudySchedule;

  constructor(database: DatabaseSync, catalog: ContentCatalog, course: Course, options: Options = {}) {
    this.#database = database;
    this.#catalog = catalog;
    this.#course = course;
    this.#clock = options.clock ?? (() => new Date());
    this.#eligible = options.eligible ?? ((user) => katakanaEligible(catalog, readLearnerMilestoneTargets(database, user, "starter_completed")) &&
      readKanaExitTargets(database, user, "hiragana").size > 0);
    this.#katakanaPassed = options.katakanaPassed ?? ((user) => readKanaExitTargets(database, user, "katakana").size > 0);
    const formal = adaptN5StudyCourse(course.units, options.version, { knowledgePoints: catalog.knowledgePoints });
    this.#version = formal.version;
    const lessons = formal.modules.flatMap(({ lessons }) => lessons);
    this.#units = new Map(lessons.flatMap(({ cards, questions }) => {
      const byCard = Map.groupBy(questions, ({ cardId }) => cardId);
      return cards.map((card) => [card.id, { card, questions: byCard.get(card.id) ?? [] }] as const);
    }));
    this.#requiresKatakana = [...this.#units.values()].some(({ card }) => card.requiresKatakana);
    this.#targets = [...this.#units.values()].map(({ card, questions }) => ({
      id: card.id, dimensions: [...new Set(questions.map(({ dimension }) => dimension))], prerequisites: card.prerequisites,
      introductionSeconds: 12, answerSeconds: 12,
    }));
    this.#prerequisiteTargets = catalog.knowledgePoints.filter(({ type }) => type === "kana")
      .map(({ id }) => ({ id, dimensions: MASTERY_DIMENSIONS_BY_TYPE.kana }));
    this.#schedule = new FormalStudySchedule(database, (user) => this.reviewCandidates(user));
  }

  useSchedule(schedule: FormalStudySchedule) {
    this.#schedule = schedule;
  }

  reviewCandidates(user: string): FormalReviewCandidate[] {
    if (!this.isEligible(user)) return [];
    const katakanaPassed = startsAtFormalN5(this.#database, user) || this.#katakanaPassed(user);
    const seen = readFormalStudyEncounters(this.#database, user, "N5");
    return [...this.#units.values()].flatMap(({ card, questions }) =>
      !katakanaPassed && card.requiresKatakana && !seen.has(card.id) ? [] :
        questions.map((question) => ({ question, card, introduced: seen.has(card.id) })));
  }

  #transaction<T>(operation: () => T): T {
    this.#database.exec("BEGIN IMMEDIATE");
    try {
      const value = operation();
      this.#database.exec("COMMIT");
      return value;
    } catch (error) {
      this.#database.exec("ROLLBACK");
      throw error;
    }
  }

  #session(user: string): Session | undefined {
    const row = readFormalStudySession(this.#database, user, "N5");
    if (!row?.day) return;
    if (this.#lastPlan?.id !== row.id || this.#lastPlan.serialized !== row.plan) {
      this.#lastPlan = { id: row.id, serialized: row.plan, plan: JSON.parse(row.plan) };
    }
    return { ...row, day: row.day, plan: this.#lastPlan.plan, feedback: row.feedback ? JSON.parse(row.feedback) : null };
  }

  #save(user: string, session: Session) {
    const serialized = JSON.stringify(session.plan);
    saveFormalStudySession(this.#database, user, "N5", { ...session, plan: serialized,
      feedback: session.feedback ? JSON.stringify(session.feedback) : null });
    this.#lastPlan = { id: session.id, serialized, plan: session.plan };
  }

  #mastery(user: string, now: Date) {
    return replayMastery(readLearnerEvidence(this.#database, user), user, now);
  }

  #availableResources(user: string, mastery: ReturnType<typeof replayMastery>, resources = this.#course.resources) {
    const completed = readLearnerMilestoneTargets(this.#database, user, "starter_completed");
    const known = new Set(this.#catalog.starterLessons.filter(({ id }) => completed.has(id)).flatMap(({ targets }) => targets));
    for (const card of mastery) if (card.hasPassed) known.add(card.item);
    return resources.filter(({ prerequisites, minimumPrerequisites }) =>
      prerequisites.filter((id) => known.has(id)).length >= minimumPrerequisites);
  }

  #state(user: string, now: Date, session = this.#session(user), savedEvidence?: StudyEvidence): N5StudyState {
    const day = studyDay(now);
    const budgetMinutes = formalStudyMinutes(this.#database, user);
    const current = session?.plan.steps[session.cursor];
    if (session && current) {
      const source = current.step.question;
      const question = source && {
        ...source,
        ...(source.kind === "input" && current.grading?.dimension === "产出" && {
          targetExpression: true as const,
          consonantHint: wordHint(this.#units.get(current.grading.item)?.card, current.grading.accepted),
        }),
        ...(source.audio && { audio: `/api/n5-study/audio/${source.id}` }),
      };
      return { phase: "active", day, budgetMinutes, session: {
        id: session.id, completed: session.cursor, total: session.plan.steps.length, estimatedSeconds: session.plan.estimatedSeconds,
        step: { ...current.step, ...(question && { question }), ...(session.feedback && { feedback: session.feedback }),
          ...(current.step.kind === "learn" && session.plan.steps[session.cursor + 1]?.step.question && { startsPractice: true }),
          ...(current.cardId && { canDeclareMastered: true }) },
      } };
    }
    const events = savedEvidence?.events ?? readLearnerEvidence(this.#database, user);
    const mastery = savedEvidence?.mastery ?? replayMastery(events, user, now);
    const byKey = new Map(mastery.map((card) => [`${card.item}:${card.dim}`, card]));
    const progress = {
      total: this.#targets.length,
      covered: countCoveredTargets(this.#targets, events, user, now),
      mastered: this.#targets.filter(({ id, dimensions }) => dimensions.every((dim) => isMastered(byKey.get(`${id}:${dim}`)))).length,
    };
    const resources = this.#availableResources(user, mastery).map(({ id, title, body, examples, checks }) =>
      ({ id, title, body, examples, checks: checks.map(({ prompt, options, accepted }) => ({ prompt, options, accepted })) }));
    return { phase: session?.day === day ? "done" : "ready", day, budgetMinutes, progress, resources,
      remainingNewItems: this.#remainingNew(user, now),
      katakanaPending: this.#requiresKatakana && !startsAtFormalN5(this.#database, user) && !this.#katakanaPassed(user) };
  }

  #enteredThroughFormalCourse(user: string): boolean {
    const start = readStartingLevel(this.#database, user);
    return startsAtOrAbove(start, "N5") ||
      (start === "beginner" && Boolean(readFormalStudySession(this.#database, user, "N5")));
  }

  isEligible(user: string): boolean {
    return !disabledSupplementalLevels(this.#database, user).has("N5") && (this.#enteredThroughFormalCourse(user) || this.#eligible(user));
  }

  #remainingNew(user: string, now: Date) {
    const start = readStartingLevel(this.#database, user);
    const limit = weeklyFormalStudyLimit(this.#database, user, !start || start === "beginner" ? "N5" : start, now,
      formalStudyMinutes(this.#database, user));
    return formalStudyRemaining(this.#database, user, now, limit);
  }

  view(user: string): N5StudyState {
    return this.isEligible(user) ? this.#state(user, this.#clock()) : { phase: "locked" };
  }

  todayAvailability(user: string, now: Date, newSeconds: number) {
    const session = this.#session(user);
    const pending = session?.plan.steps.slice(session.cursor) ?? [];
    if (pending.length) {
      return { lessonInProgress: pending.some(({ step }) => !step.reviewPreview && step.kind !== "review"),
        reviewInProgress: pending.some(({ step }) => step.reviewPreview || step.kind === "review") };
    }
    if (newSeconds <= 0 || session?.day === studyDay(now) || this.#remainingNew(user, now) === 0) return {};
    const events = readLearnerEvidence(this.#database, user);
    const mastery = replayMastery(events, user, now);
    return { newStudyAvailable: this.#planNew(user, now, newSeconds, { events, mastery }).steps.length > 0 };
  }

  hasCompletedCurriculum(user: string): boolean {
    if (!this.#targets.length || !this.#database.prepare("SELECT 1 FROM account_profiles WHERE user_id = ?").get(user)) return false;
    if (this.#lastGraduate === user) return true;
    if (!this.#enteredThroughFormalCourse(user) &&
        (!this.#eligible(user) || (this.#requiresKatakana && !this.#katakanaPassed(user)))) return false;
    const covered = countCoveredTargets(this.#targets, readLearnerEvidence(this.#database, user), user, this.#clock());
    if (covered !== this.#targets.length) return false;
    // This curriculum snapshot and the learner's historical coverage stay fixed through later reviews.
    this.#lastGraduate = user;
    return true;
  }

  #requireEligible(user: string) {
    if (!this.isEligible(user)) throw new N5StudyError("完成平假名和核心起步课后，可以开始 N5 日课。");
  }

  #newSteps(steps: readonly StudyPlanStep[]): SavedStep[] {
    const units = [...Map.groupBy(steps, ({ item }) => item)];
    const groups: (typeof units)[] = [];
    let vocabulary: typeof units = [];
    for (const entry of units) {
      if (this.#units.get(entry[0])!.card.kind === "vocabulary") {
        vocabulary.push(entry);
      } else {
        groups.push(...splitStudyGroups(vocabulary), [entry]);
        vocabulary = [];
      }
    }
    groups.push(...splitStudyGroups(vocabulary));
    const practice = groups.flatMap((group) => {
      const cards = group.map(([item]) => cardStep(this.#units.get(item)!.card));
      const questions = group.flatMap(([, entries]) => entries.flatMap((entry) => {
        if (entry.kind !== "practice") return [];
        const matching = this.#units.get(entry.item)!.questions.filter(({ dimension }) => dimension === entry.dim);
        return [matching[randomInt(matching.length)]];
      }));
      const ordered = this.#units.get(group[0][0])!.card.kind === "vocabulary"
        ? mixStudyQuestions(questions, ({ item }) => item, questionPriority, group.at(-1)?.[0])
        : questions;
      return [...cards, ...ordered.map((question) => questionStep("practice", question))];
    });
    spaceWordPractice(practice, ({ cardId, grading, step }) => {
      const word = cardId ?? grading?.item;
      if (!word || this.#units.get(word)?.card.kind !== "vocabulary") return;
      return { cardId: word, seconds: 12, question: grading,
        canDelay: !step.question?.audio && (grading?.dimension === "读音" || grading?.dimension === "知义") };
    });
    return practice;
  }

  #reviewSteps(reviews: ScheduledReviewQuestion[]): SavedStep[] {
    const independent = reviews.filter(({ reviewPreview }) => !reviewPreview);
    const guided = reviews.filter(({ reviewPreview }) => reviewPreview);
    const groups = splitStudyGroups([...Map.groupBy(guided, ({ item }) => item)]);
    return [...independent.map((question) => questionStep("review", question)), ...groups.flatMap((group) => {
      const cards = group.map(([item, [question]]) => cardStep(this.#units.get(question.cardId)!.card, item));
      const questions = mixStudyQuestions(group.flatMap(([, items]) => items), ({ item }) => item, questionPriority, group.at(-1)?.[0]);
      return [...cards, ...questions.map((question) => questionStep("review", question))];
    })];
  }

  #planNew(user: string, now: Date, newSeconds: number, { events, mastery }: StudyEvidence) {
    const directStart = startsAtFormalN5(this.#database, user);
    const katakanaPassed = directStart || this.#katakanaPassed(user);
    // Existing starter declarations continue to use their original long-interval spot checks.
    const declarations = replayDeclarations(events, user, now);
    const kanaPrerequisites = directStart ? new Set(this.#prerequisiteTargets.map(({ id }) => id)) : null;
    const targets = this.#targets.filter(({ id }) => !declarations.has(id) && (katakanaPassed || !this.#units.get(id)?.card.requiresKatakana))
      .map((target) => kanaPrerequisites && target.prerequisites.length
        ? { ...target, prerequisites: target.prerequisites.filter((id) => !kanaPrerequisites.has(id)) }
        : target);
    return planStudyDay({
      date: studyDay(now), now, budgetMinutes: newSeconds / 60, mastery, includeReviews: false,
      targets, introducedTargets: readFormalStudyEncounters(this.#database, user, "N5"),
      prerequisiteTargets: this.#prerequisiteTargets,
      maxNewTargets: this.#remainingNew(user, now),
    });
  }

  start(user: string): N5StudyState {
    return this.#transaction(() => {
      this.#requireEligible(user);
      const now = this.#clock();
      const day = studyDay(now);
      const previous = this.#session(user);
      const events = readLearnerEvidence(this.#database, user);
      const mastery = replayMastery(events, user, now);
      const savedEvidence = { events, mastery };
      if (previous && (previous.day === day || previous.cursor < previous.plan.steps.length)) {
        return this.#state(user, now, previous, savedEvidence);
      }
      const { newSeconds } = this.#schedule.preview(user, now, "N5", savedEvidence);
      const { estimatedSeconds, steps } = this.#planNew(user, now, newSeconds, savedEvidence);
      const reviews = this.#schedule.takeReview(user, now, "N5", savedEvidence);
      if (!steps.length && !reviews.length) return { ...this.#state(user, now, previous, savedEvidence), phase: "done" };
      const plan: SavedPlan = {
        version: this.#version,
        estimatedSeconds: estimatedSeconds + reviews.reduce((total, question) => total + (question.reviewCostSeconds ?? question.estimatedSeconds), 0),
        steps: [...this.#reviewSteps(reviews), ...this.#newSteps(steps)],
      };
      const session = { id: randomUUID(), day, plan, cursor: 0, feedback: null };
      reserveFormalStudy(this.#database, { user, now, level: "N5", sessionId: session.id,
        count: steps.filter(({ kind }) => kind === "learn").length });
      this.#schedule.reserveNew(user, now, estimatedSeconds);
      this.#save(user, session);
      return this.#state(user, now, session, savedEvidence);
    });
  }

  canPlayCourseAudio(user: string, asset: string): boolean {
    if (!this.isEligible(user)) return false;
    const matches = ({ audio }: { audio?: string }) => audio !== undefined && audioAssetId(audio) === asset;
    const session = this.#session(user);
    if (session?.plan.steps.slice(0, session.cursor + 1).some(({ step }) => matches(step) || step.examples?.some(matches))) return true;
    const resources = this.#course.resources.filter(({ examples }) => examples?.some(matches));
    return resources.length > 0 && this.#availableResources(user, this.#mastery(user, this.#clock()), resources).length > 0;
  }

  questionAudioReference(user: string, questionId: string): string | null {
    if (!this.isEligible(user)) return null;
    const session = this.#session(user);
    const question = session?.plan.steps[session.cursor]?.step.question;
    if (question?.id !== questionId || !question.audio) return null;
    const reference = question.audio.slice(1);
    if (!/^audio\/(n5|n5review|kana)\/[a-z0-9][a-z0-9._-]*\.mp3$/u.test(reference)) return null;
    return reference;
  }

  currentReportTarget(user: string, { sessionId, stepId }: N5StudyNext) {
    if (!this.isEligible(user)) return;
    const session = this.#session(user);
    const current = session?.plan.steps[session.cursor];
    if (!session || session.id !== sessionId || current?.step.id !== stepId) return;
    const cardId = current.cardId ?? current.reviewPreviewItem ?? current.grading?.item;
    if (!cardId) return;
    const step = this.#state(user, this.#clock(), session).session?.step;
    return { level: "N5" as const, contentVersion: session.plan.version, lessonId: n5DailyLessonId,
      cardId, questionId: current.grading?.questionId, acceptsInput: Boolean(current.step.question),
      context: { step, contentVersion: session.plan.version } };
  }

  answer(user: string, answer: N5StudyAnswer): N5StudyState {
    return this.#transaction(() => {
      this.#requireEligible(user);
      const now = this.#clock();
      const day = studyDay(now);
      const session = this.#session(user);
      const row = session?.plan.steps[session.cursor];
      if (!session || session.id !== answer.sessionId || !row?.step.question ||
          row.step.question.id !== answer.questionId || !row.grading) throw new N5StudyError("题目已更新，请重新打开日课。");
      if (session.feedback?.correct || session.feedback?.answer) return this.#state(user, now, session);
      const correct = grade(answer.answer, row.step.question, row.grading);
      const appended = appendStudyAttempt(this.#database, "n5-study", {
        userId: user, attemptId: `${answer.questionId}:${answer.attemptId}`, sessionId: session.id, day,
        reviewDue: row.step.kind === "review", contentVersion: session.plan.version, questionId: row.grading.questionId, timing: answer.timing,
        evidence: {
          user, ts: now.toISOString(), item: row.grading.item, dim: row.grading.dimension,
          outcome: correct ? "pass" : "fail", evidence: session.feedback || row.grading.reviewPreview ? "weak" : "strong",
          modality: "typed", context: row.grading.reviewPreview ? groupedReviewContext : `n5-study:${session.id}`, response_ms: answer.elapsedMs,
          ...(row.grading.spotCheckFor && { spot_check_for: row.grading.spotCheckFor }),
        },
        submission: { kind: row.step.question.kind === "choice" ? "choice" : "typed", value: answer.answer },
      });
      if (appended) {
        if (row.step.kind === "review") this.#schedule.recordCarriedReview(user, now, { ...row.grading, estimatedSeconds: row.grading.estimatedSeconds ?? 12 });
        session.day = day;
        const { accepted, wholeReading, answerMode } = row.grading;
        let message = correct ? readingFeedback(row.grading) : "再试一次。";
        if (correct && answerMode !== "exact") {
          message = nasalFeedback(answer.answer, [...accepted, ...(wholeReading ? [wholeReading] : [])], message);
        }
        session.feedback = { correct, message };
        this.#save(user, session);
      }
      return this.#state(user, now, session);
    });
  }

  reveal(user: string, { sessionId, stepId, foregroundMs }: N5StudyNext): N5StudyState {
    return this.#transaction(() => {
      this.#requireEligible(user);
      const now = this.#clock();
      const session = this.#session(user);
      const current = session?.plan.steps[session.cursor];
      if (!session || session.id !== sessionId || !current?.grading || current.step.id !== stepId ||
          !session.feedback || session.feedback.correct) throw new N5StudyError("先尝试作答一次，再查看参考答案。");
      if (!session.feedback.answer) {
        this.#recordTime(user, now, session, current, "reveal", foregroundMs);
        const { accepted } = current.grading;
        const labels = current.step.question?.options;
        const answer = labels ? labels.filter(({ id }) => accepted.includes(id)).map(({ label }) => label).join("／") : accepted.join("／");
        session.feedback = { correct: false, message: "这道题会安排复习。", answer };
        session.day = studyDay(now);
        this.#save(user, session);
      }
      return this.#state(user, now, session);
    });
  }

  next(user: string, { sessionId, stepId, foregroundMs }: N5StudyNext): N5StudyState {
    return this.#transaction(() => {
      this.#requireEligible(user);
      const now = this.#clock();
      const session = this.#session(user);
      const current = session?.plan.steps[session.cursor];
      if (!session || session.id !== sessionId || !current || current.step.id !== stepId) {
        if (session?.id === sessionId && session.plan.steps[session.cursor - 1]?.step.id === stepId) return this.#state(user, now, session);
        throw new N5StudyError("学习步骤已更新，请重新打开日课。");
      }
      if (current.step.kind !== "learn" && !session.feedback?.correct && !session.feedback?.answer) {
        throw new N5StudyError("答对本题或查看参考答案后再继续。");
      }
      this.#recordTime(user, now, session, current, "next", foregroundMs);
      return this.#advance(user, now, session, current);
    });
  }

  #recordTime(userId: string, now: Date, session: Session, current: SavedStep,
    action: "next" | "reveal" | "declare", foregroundMs?: number) {
    const review = current.step.kind === "review" || current.step.reviewPreview;
    appendFormalStudyTiming(this.#database, { userId, level: "N5", sessionId: session.id, stepId: current.step.id, action,
      mode: review ? "review" : "lesson", contentVersion: session.plan.version, occurredAt: now.toISOString(),
      phase: current.grading ? "feedback" : review ? "review-preview" : "teaching", foregroundMs,
      ...(!review && current.cardId && { newTarget: true }) });
  }

  #advance(user: string, now: Date, session: Session, current: SavedPlan["steps"][number]) {
    const milestone = { userId: user, level: "N5" as const, occurredAt: now.toISOString(), sessionId: session.id,
      contentVersion: session.plan.version };
    if (current.cardId) recordFormalStudyEncounter(this.#database, { ...milestone, targetId: current.cardId });
    session.cursor++;
    session.day = studyDay(now);
    session.feedback = null;
    if (session.cursor === session.plan.steps.length) {
      recordFormalStudyCompletion(this.#database, { ...milestone, targetId: session.id });
    }
    this.#save(user, session);
    return this.#state(user, now, session);
  }

  declareMastered(user: string, { sessionId, stepId, foregroundMs }: N5StudyNext): N5StudyState {
    return this.#transaction(() => {
      this.#requireEligible(user);
      const now = this.#clock();
      const session = this.#session(user);
      if (session?.id === sessionId && session.plan.steps[session.cursor - 1]?.step.id === stepId) return this.#state(user, now, session);
      const current = session?.plan.steps[session.cursor];
      const item = current?.cardId;
      if (!session || session.id !== sessionId || current?.step.id !== stepId || !item) {
        throw new N5StudyError("请在当前教学卡上声明已掌握。");
      }
      appendFormalStudyDeclaration(this.#database, { userId: user, item, level: "N5", occurredAt: now.toISOString(),
        contentVersion: session.plan.version });
      this.#recordTime(user, now, session, current, "declare", foregroundMs);
      session.plan = { ...session.plan, steps: session.plan.steps.filter((entry, index) => index <= session.cursor || entry.grading?.item !== item) };
      return this.#advance(user, now, session, current);
    });
  }
}

let loaded: { directory: string; course: Course } | undefined;
let service: N5StudyService | undefined;

export function configuredN5Study() {
  const directory = process.env.CURVE_N5_CONTENT_DIR;
  return directory && process.env.CURVE_REGULAR_MATERIAL === "1" && trialContentEnabled() ? directory : undefined;
}

export function configuredN5StudyCourse(catalog: ContentCatalog): Course | undefined {
  const directory = configuredN5Study();
  if (!directory || !catalog.n5Reference) return;
  if (loaded?.directory !== directory) loaded = { directory, course: loadN5StudyCurriculum(catalog, directory) };
  return loaded.course;
}

export function getN5StudyService(): N5StudyService | null {
  const directory = configuredN5Study();
  if (!directory) return null;
  if (service) return service;
  const catalog = loadContent();
  const course = configuredN5StudyCourse(catalog);
  return course ? (service = new N5StudyService(getDatabase(), catalog, course, {
    version: mountedN5Manifest(directory).database.sha256,
  })) : null;
}
