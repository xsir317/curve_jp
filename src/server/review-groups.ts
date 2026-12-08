import type { MasteryDimension } from "../domain/content.ts";
import type { LearnerEvent } from "../domain/learner.ts";
import { studyDay } from "./learning-activity.ts";

export const groupedReviewContext = "grouped-review";

export function selectReviewChecks<T>(items: readonly T[], itemOf: (entry: T) => string,
    dimensionOf: (entry: T) => MasteryDimension, evidence: readonly LearnerEvent[], day: string, limit = 1): T[] {
  const pending = new Map<string, string>();
  const shownToday = new Set<string>();
  const key = (item: string, dimension: MasteryDimension) => JSON.stringify([item, dimension]);
  for (const event of evidence.toSorted((a, b) => Date.parse(a.ts) - Date.parse(b.ts))) {
    if (!("outcome" in event)) continue;
    const id = key(event.item, event.dim);
    if (event.evidence === "strong") pending.delete(id);
    if (event.evidence !== "weak" || event.context !== groupedReviewContext) continue;
    const eventDay = studyDay(new Date(event.ts));
    if (eventDay === day) shownToday.add(event.item);
    if (eventDay < day && !pending.has(id)) pending.set(id, event.ts);
  }
  const candidates = items.flatMap((entry) => {
    const item = itemOf(entry);
    const since = pending.get(key(item, dimensionOf(entry)));
    return since && !shownToday.has(item) ? [{ entry, item, since }] : [];
  }).sort((a, b) => Date.parse(a.since) - Date.parse(b.since));
  const selected = new Set<string>();
  const checks: T[] = [];
  for (const { entry, item } of candidates) {
    if (checks.length >= limit) break;
    if (selected.has(item)) continue;
    selected.add(item);
    checks.push(entry);
  }
  return checks;
}
