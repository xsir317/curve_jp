import type { LearnerEvent } from "../domain/learner.ts";

type Declaration = { id: string; months: number; due: string; owner?: "formal" };

function nextCheck(id: string, since: string, months: number, owner?: Declaration["owner"]): Declaration {
  const date = new Date(since);
  const day = date.getUTCDate();
  date.setUTCMonth(date.getUTCMonth() + months + 1, 0);
  date.setUTCDate(Math.min(day, date.getUTCDate()));
  return { id, months, due: date.toISOString(), ...(owner && { owner }) };
}

export function replayDeclarations(events: readonly LearnerEvent[], user: string, now: Date) {
  const declarations = new Map<string, Declaration>();
  for (const event of events.toSorted((a, b) => Date.parse(a.ts) - Date.parse(b.ts))) {
    if (event.user !== user || !("item" in event) || Date.parse(event.ts) > now.getTime()) continue;
    const prior = declarations.get(event.item);
    if ("kind" in event) {
      if (!prior) declarations.set(event.item, nextCheck(event.declaration_id ?? event.ts, event.ts, 2, event.owner));
      continue;
    }
    if (!prior || event.evidence !== "strong") continue;
    if (event.outcome === "hint") {
      declarations.delete(event.item);
      continue;
    }
    if (event.spot_check_for !== prior.id || Date.parse(event.ts) < Date.parse(prior.due)) continue;
    if (event.outcome === "pass") {
      declarations.set(event.item, nextCheck(prior.id, event.ts, prior.months + 2, prior.owner));
    } else {
      declarations.delete(event.item);
    }
  }
  return declarations;
}
