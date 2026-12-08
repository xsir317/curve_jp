import { DatabaseSync } from "node:sqlite";
import type { LearnerEvent } from "../domain/learner.ts";
import { iterateLearnerEvents, type LearnerLogEvent } from "./learner-events.ts";

function exportEvidence(evidence: LearnerEvent | null) {
  if (!evidence) return null;
  const { ts } = evidence;
  if ("outcome" in evidence) {
    const { item, dim, outcome, modality, response_ms, spot_check_for } = evidence;
    return { ts, item, dim, outcome, modality, response_ms, spot_check_for, evidence: evidence.evidence };
  }
  return "concept" in evidence ? { kind: evidence.kind, concept: evidence.concept, ts }
    : { kind: evidence.kind, item: evidence.item, declaration_id: evidence.declaration_id, owner: evidence.owner, ts };
}

function exportRecord(event: LearnerLogEvent) {
  const { seq, userId, occurredAt, day, kind } = event;
  const base = { seq, userId, occurredAt, day, kind };
  switch (event.kind) {
    case "exit_passed":
      return { ...base, script: event.script };
    case "starter_completed":
    case "concept_checkpoint":
      return { ...base, targetId: event.targetId };
    case "study_card_encountered":
    case "study_lesson_completed":
      return { ...base, source: event.source, level: event.level, targetId: event.targetId,
        lessonId: event.lessonId, contentVersion: event.contentVersion };
    case "study_step_timed":
      return { ...base, source: event.source, level: event.level, stepId: event.stepId,
        lessonId: event.lessonId, contentVersion: event.contentVersion, phase: event.phase, mode: event.mode,
        action: event.action, foregroundMs: event.foregroundMs, newTarget: event.newTarget };
    case "concept_read":
    case "concept_reshown":
      return { ...base, source: event.source, evidence: exportEvidence(event.evidence) };
    case "declare_mastered":
      return { ...base, source: event.source, level: event.level, contentVersion: event.contentVersion,
        evidence: exportEvidence(event.evidence) };
    case "starter_dialogue_played":
      return { ...base, lessonId: event.lessonId, contentVersion: event.contentVersion };
    case "reading_answered":
      return { ...base, source: event.source, materialId: event.materialId, questionIndex: event.questionIndex,
        optionId: event.optionId, correct: event.correct, strength: event.strength };
    case "reading_exposed":
      return { ...base, source: event.source, materialId: event.materialId, itemId: event.itemId, strength: event.strength,
        incidental: event.incidental, legacy: event.legacy };
    case "reading_introduced":
      return { ...base, source: event.source, materialId: event.materialId, itemId: event.itemId };
    case "reading_completed":
      return { ...base, source: event.source, materialId: event.materialId };
    case "production_hinted":
    case "production_revised":
      return { ...base, source: event.source, materialId: event.materialId, itemId: event.itemId,
        correct: event.correct, strength: event.strength, wrongText: event.wrongText };
    case "reading_followup":
      return { ...base, source: event.source, materialId: event.materialId, itemId: event.itemId,
        answered: event.answered, strength: event.strength };
    case "fixed_listening_played":
      return { ...base, source: event.source, materialId: event.materialId, recordingVersion: event.recordingVersion };
  }

  const { source, attemptId, correct, responseMs, reviewDue, strength, sentence, lessonId, stage, questionKind,
    evidence, contentVersion, audioVersions, submission, level, questionId, timing } = event;
  return {
    ...base, source, attemptId, correct, responseMs, reviewDue, strength, lessonId, stage, questionKind,
    evidence: exportEvidence(evidence),
    sentence: sentence && {
      strength: sentence.strength, lessonId: sentence.lessonId, stage: sentence.stage, materialId: sentence.materialId,
      materialVersion: sentence.materialVersion, itemIds: sentence.itemIds,
    },
    contentVersion, audioVersions, submission, level, questionId, timing,
  };
}

export function* exportLearnerEvents(filename: string): Generator<string> {
  const database = new DatabaseSync(filename, { readOnly: true });
  try {
    database.exec("PRAGMA busy_timeout = 5000;");
    const events = iterateLearnerEvents(database);
    yield JSON.stringify({ format: "curve.learner-events", version: 2 }) + "\n";
    for (const event of events) yield JSON.stringify(exportRecord(event)) + "\n";
  } finally {
    database.close();
  }
}
