import { DefaultScheduler, Rating } from "ts-fsrs";
import type { MasteryDimension } from "../domain/content.ts";
import type { LearnerEvent, Mastery } from "../domain/learner.ts";

export type ReviewImportance = "high" | "normal" | "low";
const retentionByImportance = { high: 0.93, normal: 0.9, low: 0.85 } as const;
const masteryRetention = 0.8;
const schedulers = new Map(await Promise.all(Object.entries(retentionByImportance).map(async ([importance, desiredRetention]) =>
  [importance, await DefaultScheduler({
    version: "FSRS-7",
    desiredRetention,
    enableShortTerm: true,
    learningSteps: ["1m", "10m"],
    relearningSteps: ["10m"],
    allowModelOverride: false,
    enableFuzz: false,
  })] as const)));
const normalScheduler = schedulers.get("normal")!;

export function masteryScheduler(importance: ReviewImportance = "normal") {
  return schedulers.get(importance)!;
}

export type MasteryCard<D extends MasteryDimension = MasteryDimension> = Omit<Mastery, "dim"> & {
  dim: D;
  retrievability: number;
  lastOutcome: "pass" | "fail" | "hint";
  hasPassed: boolean;
};

type ReplayedCard = Pick<MasteryCard, "item" | "dim" | "lastOutcome" | "hasPassed"> & {
  card: ReturnType<typeof normalScheduler.newCard>;
  reviewedAt: Date;
};

export function replayMastery(events: readonly LearnerEvent[], user: string, now: Date,
  importance?: ReadonlyMap<string, ReviewImportance>): MasteryCard[] {
  const cards = new Map<string, ReplayedCard>();
  const orderedEvents = events.toSorted((a, b) => Date.parse(a.ts) - Date.parse(b.ts));

  for (const event of orderedEvents) {
    if (event.user !== user || !("outcome" in event) || event.evidence !== "strong") continue;
    const reviewedAt = new Date(event.ts);
    if (reviewedAt > now) continue;

    const { item, dim, outcome } = event;
    const key = `${item}:${dim}`;
    const previous = cards.get(key);
    const scheduler = masteryScheduler(importance?.get(item));
    const { card } = scheduler.review({
      card: previous?.card ?? scheduler.newCard({ cardId: key, now: reviewedAt }),
      grade: outcome === "pass" ? Rating.Good : Rating.Again,
      now: reviewedAt,
    });
    cards.set(key, {
      item, dim, card, reviewedAt, lastOutcome: outcome,
      hasPassed: outcome === "pass" || Boolean(previous?.hasPassed),
    });
  }

  return [...cards.entries()].toSorted(([a], [b]) => a.localeCompare(b, "ja")).map(([, state]) => ({
    user,
    item: state.item,
    dim: state.dim,
    due: state.card.dueAt.toISOString(),
    stability: state.card.stability,
    difficulty: state.card.difficulty,
    retrievability: normalScheduler.model.forgettingCurve(state.card, normalScheduler.chrono.difference(state.reviewedAt, now)),
    lastOutcome: state.lastOutcome,
    hasPassed: state.hasPassed,
  }));
}

export function isMastered(card: MasteryCard | undefined): boolean {
  return card?.lastOutcome === "pass" && card.retrievability >= masteryRetention;
}
