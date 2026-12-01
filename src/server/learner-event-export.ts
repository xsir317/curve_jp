import { DatabaseSync } from "node:sqlite";
import type { LearnerEvent } from "../domain/learner.ts";
import { iterateLearnerEvents, starterPlaybackEventPrefix, type LearnerLogEvent } from "./learner-events.ts";

function exportEvidence(evidence: LearnerEvent | null) {
  if (!evidence) return null;
  const { ts } = evidence;
  if ("outcome" in evidence) {
    const { item, dim, outcome, modality, response_ms, spot_check_for } = evidence;
    return { ts, item, dim, outcome, modality, response_ms, spot_check_for, evidence: evidence.evidence };
  }
  return "concept" in evidence ? { kind: evidence.kind, concept: evidence.concept, ts }
    : { kind: evidence.kind, item: evidence.item, declaration_id: evidence.declaration_id, ts };
}

function exportRecord(event: LearnerLogEvent) {
  const { seq, userId, occurredAt, day, kind } = event;
  const base = { seq, userId, occurredAt, day, kind };
  if (kind === "exit_passed") return base;
  if (event.kind !== "attempt") return { ...base, targetId: event.targetId };

  const { source, attemptId, correct, responseMs, reviewDue, strength, sentence, lessonId, stage, questionKind,
    evidence, contentVersion, audioVersions } = event;
  if (source === "starter" && attemptId.startsWith(starterPlaybackEventPrefix)) {
    return { ...base, kind: "starter_dialogue_played", lessonId, contentVersion };
  }
  return {
    ...base, source, attemptId, correct, responseMs, reviewDue, strength, lessonId, stage, questionKind,
    evidence: exportEvidence(evidence),
    sentence: sentence && {
      strength: sentence.strength, lessonId: sentence.lessonId, stage: sentence.stage, materialId: sentence.materialId,
      materialVersion: sentence.materialVersion, itemIds: sentence.itemIds,
    },
    contentVersion, audioVersions,
  };
}

export function* exportLearnerEvents(filename: string): Generator<string> {
  const database = new DatabaseSync(filename, { readOnly: true });
  try {
    database.exec("PRAGMA busy_timeout = 5000;");
    const events = iterateLearnerEvents(database);
    yield JSON.stringify({ format: "curve.learner-events", version: 1 }) + "\n";
    for (const event of events) yield JSON.stringify(exportRecord(event)) + "\n";
  } finally {
    database.close();
  }
}
