import { wordHint } from "./consonant-hint.ts";
import type { DatabaseSync } from "node:sqlite";
import type { MasteryDimension } from "../domain/content.ts";
import { isFormalReviewQuestionEligible } from "../domain/formal-review-evidence.ts";
import type { FormalStudyCard, FormalStudyLevel, FormalStudyQuestion } from "../domain/formal-study.ts";
import type { LearnerEvent } from "../domain/learner.ts";
import { startsAtOrAbove } from "../domain/learning-start.ts";
import { disabledSupplementalLevels, readStartingLevel } from "./accounts.ts";
import { studyDay } from "./learning-activity.ts";
import { readLearnerEvidence } from "./learner-events.ts";
import { replayMastery, type MasteryCard, type ReviewImportance } from "./mastery.ts";
import { selectReviewChecks } from "./review-groups.ts";
import { replayDeclarations } from "./starter-mastery.ts";
import { planStudyDay } from "./study-planner.ts";

export type ScheduledReviewQuestion = FormalStudyQuestion & { consonantHint?: string; reviewPreview?: true; reviewCostSeconds?: number };
type RankedReview = { question: ScheduledReviewQuestion; importance?: FormalStudyCard["importance"]; card?: FormalStudyCard; deferred?: true };
export type FormalReviewCandidate = RankedReview & { introduced: boolean };
type ReviewSource = (user: string) => readonly FormalReviewCandidate[];
type Evidence = { events: LearnerEvent[]; mastery: MasteryCard[] };
type ReviewCharge = { level: FormalStudyLevel; seconds: number; spotCheckFor?: string };
type DailyReview = { key: string; level: FormalStudyLevel; guided?: true; spotCheckFor?: string };
type Reservations = { usedSeconds: number; reviewKeys: string[]; spotCheckIds: string[]; extraUsed?: true;
  regularPlan?: DailyReview[]; regularStarted?: true; pendingReviewCharges?: Record<string, ReviewCharge> };
type ReviewAssessment = Pick<ScheduledReviewQuestion, "item" | "dimension" | "spotCheckFor" | "reviewCostSeconds"> &
  Partial<Pick<ScheduledReviewQuestion, "level">> &
  { estimatedSeconds?: number };
type StoredReviewStep = { step?: { kind: string }; grading?: ReviewAssessment; question?: ReviewAssessment };
const spotCheckOrder: readonly MasteryDimension[] = ["读音", "产出", "接续", "听辨", "理解", "知义", "认读"];
const importanceRank = { low: 0, normal: 1, high: 2 } as const;
const reviewCardSeconds = 12;

function masteryForCandidates(events: LearnerEvent[], user: string, now: Date, candidates: readonly FormalReviewCandidate[],
  baseline?: MasteryCard[]) {
  const importance = new Map<string, ReviewImportance>();
  for (const { question, importance: value = "normal" } of candidates) {
    const previous = importance.get(question.item);
    if (!previous || importanceRank[value] > importanceRank[previous]) importance.set(question.item, value);
  }
  if (!baseline) return replayMastery(events, user, now, importance);
  const adjusted = new Set([...importance].filter(([, value]) => value !== "normal").map(([item]) => item));
  if (!adjusted.size) return baseline;
  return [...baseline.filter(({ item }) => !adjusted.has(item)),
    ...replayMastery(events.filter((event) => "item" in event && adjusted.has(event.item)), user, now, importance)];
}

function assessmentKey(item: string, dimension: MasteryDimension) {
  return JSON.stringify([item, dimension]);
}

function dailyReview({ question }: RankedReview): DailyReview {
  return { key: assessmentKey(question.item, question.dimension), level: question.level,
    ...(question.reviewPreview && { guided: true }), ...(question.spotCheckFor && { spotCheckFor: question.spotCheckFor }) };
}

// Retain the original order and teaching mode across entry points. Never replace a
// removed, disabled or already reserved assessment with another due assessment.
function remainingPlan(plan: DailyReview[], eligible: RankedReview[]) {
  const byKey = new Map(eligible.map((entry) => [assessmentKey(entry.question.item, entry.question.dimension), entry]));
  return plan.flatMap(({ key, level, guided, spotCheckFor }): RankedReview[] => {
    const entry = byKey.get(key);
    if (!entry || entry.question.level !== level || entry.question.spotCheckFor !== spotCheckFor || (guided && !entry.card)) return [];
    return guided ? [{ ...entry, question: { ...entry.question, reviewPreview: true } }] : [entry];
  });
}

function withWordHint({ question, card }: RankedReview): ScheduledReviewQuestion {
  if (question.dimension !== "产出" || question.kind !== "text") return question;
  const consonantHint = wordHint(card, question.accepted);
  return consonantHint ? { ...question, consonantHint } : question;
}

function fitReviews(due: readonly RankedReview[], seconds: number) {
  const cards = new Set<string>();
  const planned = due.flatMap((entry) => {
    if (entry.deferred) return [];
    const { question } = entry;
    const card = question.reviewPreview ? JSON.stringify([question.level, question.cardId, question.item]) : undefined;
    const cost = question.estimatedSeconds + (card && !cards.has(card) ? reviewCardSeconds : 0);
    if (cost > seconds) return [];
    seconds -= cost;
    if (card) cards.add(card);
    return [{ ...entry, question: { ...question, ...(cost !== question.estimatedSeconds && { reviewCostSeconds: cost }) } }];
  });
  return { planned, newSeconds: seconds };
}

export function formalStudyMinutes(database: DatabaseSync, user: string) {
  const profile = database.prepare("SELECT minutes FROM account_profiles WHERE user_id = ?").get(user);
  return typeof profile?.minutes === "number" ? profile.minutes : 20;
}

export class FormalStudySchedule {
  readonly #database: DatabaseSync;
  readonly #candidates: ReviewSource;
  readonly audioVersion: (level: FormalStudyLevel, reference: string) => string | undefined;

  constructor(database: DatabaseSync, candidates: ReviewSource,
    audioVersion: (level: FormalStudyLevel, reference: string) => string | undefined = () => undefined) {
    this.#database = database;
    this.#candidates = candidates;
    this.audioVersion = audioVersion;
  }

  reviewCards(user: string, questions: readonly ScheduledReviewQuestion[]): Map<ScheduledReviewQuestion, FormalStudyCard> {
    if (!questions.some(({ reviewPreview }) => reviewPreview)) return new Map();
    const key = ({ level, cardId }: FormalStudyQuestion) => JSON.stringify([level, cardId]);
    const byKey = new Map(this.#candidates(user).flatMap(({ question, card }) => card ? [[key(question), card] as const] : []));
    return new Map(questions.flatMap((question) => {
      const card = question.reviewPreview && byKey.get(key(question));
      return card ? [[question, card] as const] : [];
    }));
  }

  #reservations(user: string, day: string): Reservations {
    const row = this.#database.prepare("SELECT plan FROM formal_study_daily_plans WHERE user_id = ? AND day = ?").get(user, day);
    const state: Reservations = { usedSeconds: 0, reviewKeys: [], spotCheckIds: [],
      ...(typeof row?.plan === "string" && JSON.parse(row.plan)) };
    // Pre-upgrade plans saved only issued assessments. Finish the existing
    // snapshots without interpreting yet another batch as today's assignment.
    if (!state.regularPlan && state.reviewKeys.length) {
      state.regularPlan = [];
      if (!state.extraUsed) state.regularStarted = true;
    }
    return state;
  }

  #write(user: string, day: string, state: Reservations) {
    this.#database.prepare(`INSERT INTO formal_study_daily_plans (user_id, day, plan) VALUES (?, ?, ?)
      ON CONFLICT(user_id, day) DO UPDATE SET plan = excluded.plan`).run(user, day, JSON.stringify(state));
  }

  #reservePendingReviews(user: string, reserved: Set<string>, reservedChecks: Set<string>) {
    const disabled = disabledSupplementalLevels(this.#database, user);
    const active = this.#database.prepare(`
      SELECT scope, plan, cursor FROM formal_study_sessions WHERE user_id = ?
        AND cursor < json_array_length(plan, '$.steps')
      UNION ALL
      SELECT e.scope, e.plan, e.cursor FROM formal_study_elective_sessions e
      JOIN account_profiles p ON p.user_id = e.user_id AND p.include_advanced_electives = 1
      WHERE e.user_id = ? AND e.cursor < json_array_length(e.plan, '$.steps')
    `).all(user, user) as { scope: string; plan: string; cursor: number }[];
    const timed = new Set(reserved);
    let seconds = 0;
    let inProgress = false;
    for (const { scope, plan, cursor } of active) {
      if (scope !== "review" && disabled.has(scope as FormalStudyLevel)) continue;
      const { steps, mode } = JSON.parse(plan) as { steps: StoredReviewStep[]; mode?: string };
      const isN5 = scope === "N5";
      for (const step of steps.slice(cursor)) {
        const assessment = isN5 ? step.grading : step.question;
        if (!assessment || (assessment.level && disabled.has(assessment.level))) continue;
        if (assessment.spotCheckFor) reservedChecks.add(assessment.spotCheckFor);
        const key = assessmentKey(assessment.item, assessment.dimension);
        reserved.add(key);
        const isReview = isN5 ? step.step?.kind === "review" : mode === "review";
        if (!isReview) continue;
        inProgress = true;
        if (timed.has(key)) continue;
        timed.add(key);
        seconds += assessment.reviewCostSeconds ?? assessment.estimatedSeconds ?? (isN5 ? 12 : 30);
      }
    }
    return { seconds, inProgress };
  }

  #plan(user: string, now: Date, evidence?: Evidence) {
    const day = studyDay(now);
    const state = this.#reservations(user, day);
    const disabled = disabledSupplementalLevels(this.#database, user);
    for (const [key, charge] of Object.entries(state.pendingReviewCharges ?? {})) {
      if (!disabled.has(charge.level)) continue;
      state.reviewKeys = state.reviewKeys.filter((reserved) => reserved !== key);
      state.spotCheckIds = state.spotCheckIds.filter((reserved) => reserved !== charge.spotCheckFor);
      state.usedSeconds -= charge.seconds;
      delete state.pendingReviewCharges![key];
    }
    const reserved = new Set(state.reviewKeys);
    const reservedChecks = new Set(state.spotCheckIds);
    // Legacy and carried-over review sessions may contain steps without a reservation for today.
    const { seconds: pendingSeconds, inProgress } = this.#reservePendingReviews(user, reserved, reservedChecks);
    // A lesson's short-term repetitions belong to new study, including a lesson
    // resumed from yesterday. A different dimension of the same word stays eligible.
    const practiced = this.#database.prepare(`
      SELECT DISTINCT json_extract(payload_json, '$.evidence.item') AS item, json_extract(payload_json, '$.evidence.dim') AS dim
      FROM learner_event_log_v2 WHERE user_id = ? AND day = ? AND kind = 'attempt'
        AND source IN ('n5-study','n4-study','n3-study','n2-study','n1-study')
        AND json_extract(payload_json, '$.reviewDue') = 0
    `).all(user, day) as { item: string; dim: MasteryDimension }[];
    for (const { item, dim } of practiced) reserved.add(assessmentKey(item, dim));
    const baseline = disabled.size ? undefined : evidence;
    const events = baseline?.events ?? readLearnerEvidence(this.#database, user, undefined, disabled);
    const candidates = this.#candidates(user).filter(({ question }) => !disabled.has(question.level));
    const mastery = masteryForCandidates(events, user, now, candidates, baseline?.mastery);
    const declarations = replayDeclarations(events, user, now);
    const start = readStartingLevel(this.#database, user);
    const preferredLevel = startsAtOrAbove(start, "N4") ? start : undefined;
    const represented = new Map<string, Map<MasteryDimension, RankedReview>>();
    const spotChecks = new Map<string, RankedReview>();
    const introduced = new Set<string>();
    let allSeconds = 0;
    for (const { question, introduced: seen, importance, card } of candidates) {
      const { item, dimension } = question;
      if (question.evidence === "weak" || (importance === "low" && dimension === "产出") || !isFormalReviewQuestionEligible(question)) continue;
      if (seen) introduced.add(item);
      if (reserved.has(assessmentKey(item, dimension))) continue;
      const preferred = seen && question.level === preferredLevel;
      const declaration = declarations.get(item);
      if (declaration) {
        if (declaration.owner !== "formal" || Date.parse(declaration.due) > now.getTime() || reservedChecks.has(declaration.id)) continue;
        const current = spotChecks.get(declaration.id);
        if (!current || spotCheckOrder.indexOf(dimension) < spotCheckOrder.indexOf(current.question.dimension) ||
          (dimension === current.question.dimension && preferred && current.question.level !== preferredLevel)) {
          spotChecks.set(declaration.id, { question: { ...question, spotCheckFor: declaration.id }, importance, card });
        }
        continue;
      }
      const dimensions = represented.get(item) ?? new Map<MasteryDimension, RankedReview>();
      const current = dimensions.get(dimension);
      if (current && (!preferred || current.question.level === preferredLevel)) continue;
      dimensions.set(dimension, { question, importance, card });
      represented.set(item, dimensions);
      allSeconds += question.estimatedSeconds - (current?.question.estimatedSeconds ?? 0);
    }

    const targets = [...represented].map(([id, dimensions]) => ({ id, dimensions: [...dimensions.keys()],
      prerequisites: [], introductionSeconds: 0,
      answerSeconds: (dimension: MasteryDimension) => dimensions.get(dimension)!.question.estimatedSeconds }));
    const { steps } = planStudyDay({ date: day, now, targets, mastery, reviewOnly: true, introducedTargets: introduced,
      budgetMinutes: Math.ceil(allSeconds / 60) });
    const regular = steps.flatMap((step) => step.kind === "review" ? [represented.get(step.item)!.get(step.dim)!] : []);
    const alreadyReserved = new Set([...reserved].map((entry) => (JSON.parse(entry) as [string, string])[0]));
    const available = Math.max(0, formalStudyMinutes(this.#database, user) * 60 - state.usedSeconds - pendingSeconds);
    const pending = selectReviewChecks(regular.filter(({ card, question }) => card && !alreadyReserved.has(question.item)),
      ({ question }) => question.item, ({ question }) => question.dimension, events, day, Infinity);
    const checks = pending.toSorted((a, b) => Number(a.importance === "low") - Number(b.importance === "low"))
      .slice(0, Math.max(1, Math.floor(available / 210)));
    const pendingItems = new Set(pending.map(({ question }) => question.item));
    const guided = regular.filter((entry) => !checks.includes(entry)).map((entry): RankedReview =>
      pendingItems.has(entry.question.item) ? { ...entry, deferred: true }
        : entry.card ? { ...entry, question: { ...entry.question, reviewPreview: true } } : entry);
    const due = [...spotChecks.values(), ...checks, ...guided].sort((first, second) =>
      Number(first.importance === "low") - Number(second.importance === "low"));
    const selection = state.regularPlan ? remainingPlan(state.regularPlan, [...spotChecks.values(), ...regular]) : due;
    const { planned, newSeconds } = fitReviews(selection, available);
    // preview is read-only. The first successful reservation persists the shared
    // scope (including an empty list) in the same transaction as the lesson.
    state.regularPlan ??= planned.map(dailyReview);
    const completedToday = state.regularStarted && !inProgress && !planned.length &&
      !Object.keys(state.pendingReviewCharges ?? {}).length;
    return { day, state, due, planned, newSeconds, completedToday };
  }

  preview(user: string, now: Date, level?: FormalStudyLevel, evidence?: Evidence) {
    const { state, due, planned, newSeconds, completedToday } = this.#plan(user, now, evidence);
    const matches = ({ question }: RankedReview) => !level || question.level === level;
    const eligibleDue = due.filter(matches);
    const lowImportanceDue = eligibleDue.filter(({ importance }) => importance === "low").length;
    return { due: eligibleDue.length, available: planned.filter(matches).length, newSeconds,
      ...(completedToday && { completedToday: true as const }),
      ...(lowImportanceDue && { lowImportanceDue }), ...(this.#extraAvailable(user, state, due, planned) && { extraAvailable: true }) };
  }

  #extraAvailable(user: string, state: Reservations, due: RankedReview[], planned: RankedReview[]) {
    return !state.extraUsed && planned.length === 0 && fitReviews(due, this.#extraSeconds(user)).planned.length > 0;
  }

  #extraSeconds(user: string) {
    return Math.min(300, formalStudyMinutes(this.#database, user) * 60);
  }

  #rememberReview(state: Reservations, question: ReviewAssessment, scheduleTime: boolean) {
    const key = assessmentKey(question.item, question.dimension);
    if (state.reviewKeys.includes(key)) return false;
    const seconds = scheduleTime ? (question.reviewCostSeconds ?? question.estimatedSeconds ?? 30) : 0;
    state.usedSeconds += seconds;
    state.reviewKeys.push(key);
    if (question.spotCheckFor) state.spotCheckIds.push(question.spotCheckFor);
    return true;
  }

  #reserveReview(state: Reservations, question: ScheduledReviewQuestion, regular: boolean) {
    if (!this.#rememberReview(state, question, regular)) return;
    state.pendingReviewCharges ??= {};
    state.pendingReviewCharges[assessmentKey(question.item, question.dimension)] = {
      level: question.level, seconds: regular ? question.reviewCostSeconds ?? question.estimatedSeconds : 0,
      spotCheckFor: question.spotCheckFor,
    };
  }

  // Call within the same immediate transaction that saves the generated session.
  takeReview(user: string, now: Date, level?: FormalStudyLevel, evidence?: Evidence): ScheduledReviewQuestion[] {
    const { day, state, planned } = this.#plan(user, now, evidence);
    const relevant = planned.filter(({ question }) => !level || question.level === level).map((entry) => {
      const { reviewCostSeconds, ...assessment } = withWordHint(entry);
      return assessment;
    });
    const taken = fitReviews(relevant.map((question) => ({ question })), Infinity).planned.map(({ question }) => question);
    if (!taken.length) return [];
    state.regularStarted = true;
    for (const question of taken) this.#reserveReview(state, question, true);
    this.#write(user, day, state);
    return taken;
  }

  takeExtraReview(user: string, now: Date): ScheduledReviewQuestion[] {
    const { day, state, due, planned } = this.#plan(user, now);
    if (!this.#extraAvailable(user, state, due, planned)) return [];
    const taken = fitReviews(due, this.#extraSeconds(user)).planned.map(withWordHint);
    for (const question of taken) this.#reserveReview(state, question, false);
    state.extraUsed = true;
    this.#write(user, day, state);
    return taken;
  }

  #stateForReservation(user: string, now: Date) {
    const existing = this.#reservations(user, studyDay(now));
    return existing.regularPlan ? existing : this.#plan(user, now).state;
  }

  recordCarriedReview(user: string, now: Date, question: ReviewAssessment, extra = false) {
    const day = studyDay(now);
    const state = this.#stateForReservation(user, now);
    const added = this.#rememberReview(state, question, true);
    if (added && !extra) state.regularStarted = true;
    const key = assessmentKey(question.item, question.dimension);
    const pending = state.pendingReviewCharges?.[key];
    if (pending) delete state.pendingReviewCharges![key];
    if (added || pending) this.#write(user, day, state);
  }

  reserveNew(user: string, now: Date, seconds: number) {
    if (seconds <= 0) return;
    const day = studyDay(now);
    const state = this.#stateForReservation(user, now);
    state.usedSeconds += seconds;
    this.#write(user, day, state);
  }
}
