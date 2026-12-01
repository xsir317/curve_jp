import { DefaultScheduler, Rating } from "ts-fsrs";
import type { MasteryDimension } from "../domain/content.ts";
import type { LearnerEvent, Mastery } from "../domain/learner.ts";

const reviewRetention = 0.9;
const masteryRetention = 0.8;
const scheduler = await DefaultScheduler({
  version: "FSRS-7",
  desiredRetention: reviewRetention,
  enableShortTerm: true,
  learningSteps: ["1m", "10m"],
  relearningSteps: ["10m"],
  allowModelOverride: false,
  enableFuzz: false,
});

export type MasteryCard<D extends MasteryDimension = MasteryDimension> = Omit<Mastery, "dim"> & {
  dim: D;
  retrievability: number;
  lastOutcome: "pass" | "fail" | "hint";
  hasPassed: boolean;
};

type ReplayedCard = Pick<MasteryCard, "item" | "dim" | "lastOutcome" | "hasPassed"> & {
  card: ReturnType<typeof scheduler.newCard>;
  reviewedAt: Date;
};

export function replayMastery(events: readonly LearnerEvent[], user: string, now: Date): MasteryCard[] {
  const cards = new Map<string, ReplayedCard>();
  const orderedEvents = events.toSorted((a, b) => Date.parse(a.ts) - Date.parse(b.ts));

  for (const event of orderedEvents) {
    if (event.user !== user || !("outcome" in event) || event.evidence !== "strong") continue;
    const reviewedAt = new Date(event.ts);
    if (reviewedAt > now) continue;

    const { item, dim, outcome } = event;
    const key = `${item}:${dim}`;
    const previous = cards.get(key);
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
    retrievability: scheduler.model.forgettingCurve(state.card, scheduler.chrono.difference(state.reviewedAt, now)),
    lastOutcome: state.lastOutcome,
    hasPassed: state.hasPassed,
  }));
}

export function isMastered(card: MasteryCard | undefined): boolean {
  return card?.lastOutcome === "pass" && card.retrievability >= masteryRetention;
}
