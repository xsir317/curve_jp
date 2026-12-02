import type { DatabaseSync } from "node:sqlite";
import type { RegularDaySummary } from "../domain/regular-study.ts";
import { readLearnerEvents } from "./learner-events.ts";
import { studyDay } from "./learning-activity.ts";

export function regularDaySummary(database: DatabaseSync, user: string, materialId: string, day: string,
  itemLabel?: (id: string) => string | undefined): RegularDaySummary {
  const comprehension = { correct: 0, answered: 0 };
  const introduced = new Set<string>();
  const verified = new Set<string>();
  const missedReviews = new Set<string>();
  const help = new Set<string>();

  for (const event of readLearnerEvents(database, user)) {
    if (event.kind === "reading_answered" && event.materialId === materialId) {
      comprehension.answered++;
      comprehension.correct += Number(event.correct);
      continue;
    }
    const eventDay = event.occurredAt ? studyDay(new Date(event.occurredAt)) : event.day;
    if (eventDay !== day) continue;
    if (event.kind === "reading_introduced" && event.materialId === materialId) {
      introduced.add(event.itemId);
    } else if (event.kind === "reading_followup") {
      help.add(event.itemId);
    } else if (event.kind === "attempt" && event.evidence && "outcome" in event.evidence) {
      const { item, outcome, evidence } = event.evidence;
      if (outcome === "hint") help.add(item);
      if (evidence === "strong" && outcome === "pass") verified.add(item);
      if (evidence === "strong" && outcome === "fail" && event.reviewDue) missedReviews.add(item);
    }
  }

  const labels = (ids: ReadonlySet<string>) => [...ids].map((id) => itemLabel?.(id) ?? id);
  return { day, comprehension, introduced: labels(introduced), verified: labels(verified),
    missedReviews: labels(missedReviews), help: labels(help) };
}
