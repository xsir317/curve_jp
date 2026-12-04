import type { MasteryDimension } from "../domain/content.ts";
import { isMastered, type MasteryCard } from "./mastery.ts";

type RequiredDimensions = { id: string; dimensions: readonly MasteryDimension[] };

export type StudyTarget<D extends MasteryDimension = MasteryDimension> = {
  id: string;
  dimensions: readonly D[];
  prerequisites: readonly string[];
  introductionSeconds: number;
  answerSeconds: number | ((dimension: D) => number);
};

export type StudyPlanStep<D extends MasteryDimension = MasteryDimension> =
  | { kind: "learn"; item: string }
  | { kind: "review"; item: string; dim: D }
  | { kind: "practice"; item: string; dim: D };

export type StudyDailyPlan<D extends MasteryDimension = MasteryDimension> = {
  date: string;
  estimatedSeconds: number;
  steps: StudyPlanStep<D>[];
};

type PlanInput<D extends MasteryDimension> = {
  date: string;
  now: Date;
  budgetMinutes: number;
  targets: readonly StudyTarget<D>[];
  mastery: readonly MasteryCard[];
  prerequisiteTargets?: readonly RequiredDimensions[];
  isNewEligible?: (target: StudyTarget<D>) => boolean;
  reviewOnly?: boolean;
  includeReviews?: boolean;
  introducedTargets?: ReadonlySet<string>;
  oneReviewPerItem?: boolean;
  maxNewTargets?: number;
};

function answerDuration<D extends MasteryDimension>(target: StudyTarget<D>, dim: D): number {
  const seconds = typeof target.answerSeconds === "number" ? target.answerSeconds : target.answerSeconds(dim);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : Infinity;
}

export function planStudyDay<D extends MasteryDimension>({
  date, now, budgetMinutes, targets, mastery, prerequisiteTargets = [], isNewEligible, reviewOnly = false,
  includeReviews = true, introducedTargets, oneReviewPerItem = false, maxNewTargets = Infinity,
}: PlanInput<D>): StudyDailyPlan<D> {
  const requestedSeconds = Math.floor(budgetMinutes * 60);
  const budgetSeconds = Number.isFinite(requestedSeconds) ? Math.max(0, requestedSeconds) : 0;
  const at = now.getTime();
  const cards = new Map(mastery.map((card) => [`${card.item}:${card.dim}`, card]));
  const cardFor = (item: string, dim: MasteryDimension) => cards.get(`${item}:${dim}`);
  const started = new Set(targets.filter(({ id, dimensions }) => introducedTargets?.has(id) || dimensions.some((dim) => cardFor(id, dim)))
    .map(({ id }) => id));
  const due = includeReviews ? targets.filter(({ id }) => started.has(id)).flatMap((target) => target.dimensions.flatMap((dim) => {
    const card = cardFor(target.id, dim);
    const dueAt = card ? Date.parse(card.due) : Number.MIN_SAFE_INTEGER;
    const strength = card?.lastOutcome === "pass" ? card.retrievability : 0;
    return dueAt <= at ? [{ target, dim, dueAt, strength }] : [];
  })) : [];

  const plan: StudyDailyPlan<D> = { date, estimatedSeconds: 0, steps: [] };
  const reviewed = new Set<string>();
  for (const { target, dim } of due.toSorted((a, b) => a.strength - b.strength || a.dueAt - b.dueAt)) {
    if (oneReviewPerItem && reviewed.has(target.id)) continue;
    const seconds = answerDuration(target, dim);
    if (plan.estimatedSeconds + seconds > budgetSeconds) continue;
    plan.steps.push({ kind: "review", item: target.id, dim });
    reviewed.add(target.id);
    plan.estimatedSeconds += seconds;
  }
  if (reviewOnly) return plan;

  const dimensionsById = new Map([...targets, ...prerequisiteTargets].map(({ id, dimensions }) => [id, dimensions]));
  const hasMasteredPrerequisite = (id: string) => {
    const dimensions = dimensionsById.get(id);
    return Boolean(dimensions?.length && dimensions.every((dim) => isMastered(cardFor(id, dim))));
  };

  let newTargets = 0;
  for (const target of targets) {
    if (newTargets >= maxNewTargets) break;
    if (started.has(target.id) || !target.dimensions.length || isNewEligible?.(target) === false) continue;
    if (!target.prerequisites.every(hasMasteredPrerequisite)) continue;
    if (!Number.isFinite(target.introductionSeconds) || target.introductionSeconds < 0) continue;
    const seconds = target.dimensions.reduce((sum, dim) => sum + answerDuration(target, dim), target.introductionSeconds);
    if (plan.estimatedSeconds + seconds > budgetSeconds) continue;

    plan.steps.push({ kind: "learn", item: target.id });
    for (const dim of target.dimensions) plan.steps.push({ kind: "practice", item: target.id, dim });
    plan.estimatedSeconds += seconds;
    newTargets++;
  }

  return plan;
}
