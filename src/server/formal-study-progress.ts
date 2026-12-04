import { MasteryDimensionSchema, type MasteryDimension } from "../domain/content.ts";
import type { FormalStudyProgress } from "../domain/study.ts";
import type { LearnerLogEvent } from "./learner-events.ts";
import { isMastered, replayMastery } from "./mastery.ts";

function compareDimensions(items: readonly ReadonlyMap<MasteryDimension, boolean>[],
  dimensions: readonly FormalStudyProgress["dimensions"][number][]) {
  let comparison: FormalStudyProgress["comparison"];
  for (const [index, { dimension: first }] of dimensions.entries()) {
    for (const { dimension: second } of dimensions.slice(index + 1)) {
      let comparable = 0;
      let difference = 0;
      for (const item of items) {
        const a = item.get(first);
        const b = item.get(second);
        if (a === undefined || b === undefined) continue;
        comparable++;
        difference += Number(a) - Number(b);
      }
      const fewer = Math.abs(difference);
      if (fewer < 2 || (comparison && fewer <= comparison.fewer)) continue;
      comparison = { strength: difference > 0 ? first : second, weakness: difference > 0 ? second : first, comparable, fewer };
    }
  }
  return comparison;
}

export function buildFormalStudyProgress(events: readonly LearnerLogEvent[], user: string, now: Date): FormalStudyProgress | undefined {
  const evidence = events.flatMap((event) => {
    if (event.kind !== "attempt" || !/^n[1-5]-study$/u.test(event.source)) return [];
    const attempt = event.evidence;
    if (!attempt || !("outcome" in attempt) || attempt.evidence !== "strong" || attempt.outcome === "hint") return [];
    // Earlier N3 logs lack the question ID needed to distinguish direct-gloss questions from contextual ones.
    if (event.source === "n3-study" && attempt.dim === "知义" && !event.questionId) return [];
    return [attempt];
  });
  const results = new Map<string, Map<MasteryDimension, boolean>>();
  const counts = new Map<MasteryDimension, FormalStudyProgress["dimensions"][number]>();
  for (const card of replayMastery(evidence, user, now)) {
    const known = isMastered(card);
    const item = results.get(card.item) ?? new Map<MasteryDimension, boolean>();
    item.set(card.dim, known);
    results.set(card.item, item);
    const count = counts.get(card.dim) ?? { dimension: card.dim, assessed: 0, mastered: 0 };
    count.assessed++;
    count.mastered += Number(known);
    counts.set(card.dim, count);
  }
  const dimensions = MasteryDimensionSchema.options.flatMap((dimension) => {
    const count = counts.get(dimension);
    return count ? [count] : [];
  });
  if (!dimensions.length) return;
  const comparison = compareDimensions([...results.values()], dimensions);
  return { dimensions, ...(comparison && { comparison }) };
}
