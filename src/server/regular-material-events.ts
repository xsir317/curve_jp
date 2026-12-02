import type { DatabaseSync } from "node:sqlite";
import { appendRegularLearnerEvent } from "./learner-events.ts";
import type { RegularMaterial } from "./regular-material-scope.ts";

type ReadingEventPosition = { userId: string; materialId: string; occurredAt: string | null; day?: string };

export function recordReadingAnswer(database: DatabaseSync, position: ReadingEventPosition,
  material: RegularMaterial, questionIndex: number, optionId: string) {
  const question = material.comprehension[questionIndex];
  if (!question?.options.some(({ id }) => id === optionId)) return;
  appendRegularLearnerEvent(database, { ...position, kind: "reading_answered",
    targetId: `${position.materialId}:${questionIndex}`, questionIndex, optionId, correct: optionId === question.answerId });
}

export function recordCompletedReading(database: DatabaseSync, position: ReadingEventPosition, material: RegularMaterial) {
  appendRegularLearnerEvent(database, { ...position, kind: "reading_completed", targetId: position.materialId });
  const incidentalItems = new Set(material.incidentalItemIds);
  const targets = new Set(material.targetItemIds);
  for (const itemId of new Set(material.itemIds)) {
    const targetId = `${position.materialId}:${itemId}`;
    const incidental = incidentalItems.has(itemId);
    appendRegularLearnerEvent(database, { ...position, kind: "reading_exposed", targetId, itemId, incidental,
      legacy: material.targetItemIds === undefined });
    if (targets.has(itemId) && !incidental) {
      appendRegularLearnerEvent(database, { ...position, kind: "reading_introduced", targetId, itemId });
    }
  }
}

export function catchUpRegularReadingEvents(database: DatabaseSync) {
  const rows = database.prepare(`
    SELECT material.id, material.user_id, material.phase, material.payload, material.answers, material.completed_day
    FROM regular_materials AS material
    WHERE (material.phase = 'completed' AND NOT EXISTS (
      SELECT 1 FROM learner_event_log_v2 AS event
      WHERE event.user_id = material.user_id AND event.kind = 'reading_completed' AND event.source = 'regular'
        AND event.target_id = material.id
    )) OR (material.phase = 'active' AND EXISTS (
      SELECT 1 FROM json_each(material.answers) AS answer
      WHERE NOT EXISTS (
        SELECT 1 FROM learner_event_log_v2 AS event
        WHERE event.user_id = material.user_id AND event.kind = 'reading_answered' AND event.source = 'regular'
          AND event.target_id = material.id || ':' || answer.key
      )
    )) ORDER BY material.rowid
  `).iterate() as Iterable<{ id: string; user_id: string; phase: "active" | "completed"; payload: string;
    answers: string; completed_day: string | null }>;
  for (const row of rows) {
    const material = JSON.parse(row.payload) as RegularMaterial;
    const position = { userId: row.user_id, materialId: row.id, occurredAt: null, day: row.completed_day ?? undefined };
    (JSON.parse(row.answers) as string[]).forEach((optionId, index) => recordReadingAnswer(database, position, material, index, optionId));
    if (row.phase === "completed") recordCompletedReading(database, position, material);
  }
}
