import type { DatabaseSync } from "node:sqlite";
import type { FormalStudyLevel } from "../domain/formal-study.ts";
import {
  appendFormalStudyMilestone, formalStudySource, type FormalStudyMilestone, type FormalStudyMilestoneWrite,
} from "./learner-events.ts";
import { legacyStudyBridgeEnabled } from "./legacy-study-bridge.ts";

export type FormalStudyScope = FormalStudyLevel | "review";

type FormalStudySession = {
  id: string;
  day: string | null;
  plan: string;
  cursor: number;
  feedback: string | null;
};

const previousCourseTables = { N3: "n3_study", N4: "n4_study" } as const;

function withCompatibilityWrite<T>(database: DatabaseSync, write: () => T): T {
  database.exec("SAVEPOINT formal_study_store");
  try {
    const result = write();
    database.exec("RELEASE formal_study_store");
    return result;
  } catch (error) {
    database.exec("ROLLBACK TO formal_study_store; RELEASE formal_study_store");
    throw error;
  }
}

export function readFormalStudySession(database: DatabaseSync, user: string, scope: FormalStudyScope) {
  return database.prepare(`
    SELECT id, day, plan, cursor, feedback FROM formal_study_sessions WHERE user_id = ? AND scope = ?
  `).get(user, scope) as FormalStudySession | undefined;
}

export function saveFormalStudySession(database: DatabaseSync, user: string, scope: FormalStudyScope, {
  id, day, plan, cursor, feedback,
}: FormalStudySession) {
  if (scope === "N5" && day === null) throw new Error("N5 日课缺少学习日期。");

  const saveShared = () => database.prepare(`
    INSERT INTO formal_study_sessions (user_id, scope, id, day, plan, cursor, feedback) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (user_id, scope) DO UPDATE SET id = excluded.id, plan = excluded.plan,
      day = CASE WHEN excluded.scope IN ('N3', 'N4') AND excluded.id = formal_study_sessions.id
        THEN coalesce(excluded.day, formal_study_sessions.day) ELSE excluded.day END,
      cursor = excluded.cursor, feedback = excluded.feedback
  `).run(user, scope, id, day, plan, cursor, feedback);
  if ((scope !== "N5" && scope !== "N4" && scope !== "N3") || !legacyStudyBridgeEnabled(database)) {
    saveShared();
    return;
  }

  // The installed rollback image can still write course snapshots in the old formats.
  withCompatibilityWrite(database, () => {
    saveShared();
    if (scope === "N5") {
      database.prepare(`
        INSERT INTO n5_study_sessions (user_id, id, day, plan, cursor, feedback) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT (user_id) DO UPDATE SET id = excluded.id, day = excluded.day, plan = excluded.plan,
          cursor = excluded.cursor, feedback = excluded.feedback
      `).run(user, id, day, plan, cursor, feedback);
      return;
    }
    const table = previousCourseTables[scope];
    database.prepare(`
      INSERT INTO ${table}_sessions (user_id, id, plan, cursor, feedback) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (user_id) DO UPDATE SET id = excluded.id, plan = excluded.plan,
        cursor = excluded.cursor, feedback = excluded.feedback
    `).run(user, id, plan, cursor, feedback);
  });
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

function recordMilestone(database: DatabaseSync, kind: FormalStudyMilestone, input: FormalStudyMilestoneWrite) {
  const { level, userId, targetId, occurredAt } = input;
  if ((level !== "N3" && level !== "N4") || !legacyStudyBridgeEnabled(database)) {
    return appendFormalStudyMilestone(database, kind, input);
  }
  const table = previousCourseTables[level];
  return withCompatibilityWrite(database, () => {
    // Write full metadata before mirroring to the narrower legacy table. Its trigger keeps the first event.
    const inserted = appendFormalStudyMilestone(database, kind, input);
    const target = kind === "study_card_encountered" ? "exposures (user_id, card_id, seen_at)"
      : "lessons (user_id, lesson_id, completed_at)";
    database.prepare(`INSERT INTO ${table}_${target} VALUES (?, ?, ?) ON CONFLICT DO NOTHING`)
      .run(userId, targetId, occurredAt);
    return inserted;
  });
}

export function recordFormalStudyEncounter(database: DatabaseSync, input: FormalStudyMilestoneWrite) {
  return recordMilestone(database, "study_card_encountered", input);
}

export function recordFormalStudyCompletion(database: DatabaseSync, input: FormalStudyMilestoneWrite) {
  return recordMilestone(database, "study_lesson_completed", input);
}
