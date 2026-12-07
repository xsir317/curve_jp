import type { DatabaseSync } from "node:sqlite";
import type { FormalStudyLevel } from "../domain/formal-study.ts";
import {
  appendFormalStudyMilestone, formalStudySource, type FormalStudyMilestone, type FormalStudyMilestoneWrite,
} from "./learner-events.ts";

export type FormalStudyScope = FormalStudyLevel | "review";

type FormalStudySession = {
  id: string;
  day: string | null;
  plan: string;
  cursor: number;
  feedback: string | null;
};

export function readFormalStudySession(database: DatabaseSync, user: string, scope: FormalStudyScope, elective = false) {
  const table = elective ? "formal_study_elective_sessions" : "formal_study_sessions";
  return database.prepare(`SELECT id, day, plan, cursor, feedback FROM ${table} WHERE user_id = ? AND scope = ?`)
    .get(user, scope) as FormalStudySession | undefined;
}

export function saveFormalStudySession(database: DatabaseSync, user: string, scope: FormalStudyScope, {
  id, day, plan, cursor, feedback,
}: FormalStudySession, elective = false) {
  if (scope === "N5" && day === null) throw new Error("N5 日课缺少学习日期。");
  const table = elective ? "formal_study_elective_sessions" : "formal_study_sessions";

  database.prepare(`
    INSERT INTO ${table} (user_id, scope, id, day, plan, cursor, feedback) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (user_id, scope) DO UPDATE SET id = excluded.id, plan = excluded.plan,
      day = CASE WHEN excluded.scope IN ('N3', 'N4') AND excluded.id = ${table}.id
        THEN coalesce(excluded.day, ${table}.day) ELSE excluded.day END,
      cursor = excluded.cursor, feedback = excluded.feedback
  `).run(user, scope, id, day, plan, cursor, feedback);
}

function readMilestones(database: DatabaseSync, user: string, level: FormalStudyLevel, kind: FormalStudyMilestone) {
  const rows = database.prepare(`
    SELECT target_id FROM learner_event_log_v2 WHERE user_id = ? AND kind = ? AND source = ?
  `).all(user, kind, formalStudySource(level)) as { target_id: string }[];
  return new Set(rows.map(({ target_id }) => target_id));
}

export function readFormalStudyEncounters(database: DatabaseSync, user: string, level: FormalStudyLevel) {
  return readMilestones(database, user, level, "study_card_encountered");
}

export function readFormalStudyCompletions(database: DatabaseSync, user: string, level: FormalStudyLevel) {
  return readMilestones(database, user, level, "study_lesson_completed");
}

export function recordFormalStudyEncounter(database: DatabaseSync, input: FormalStudyMilestoneWrite) {
  return appendFormalStudyMilestone(database, "study_card_encountered", input);
}

export function recordFormalStudyCompletion(database: DatabaseSync, input: FormalStudyMilestoneWrite) {
  return appendFormalStudyMilestone(database, "study_lesson_completed", input);
}
