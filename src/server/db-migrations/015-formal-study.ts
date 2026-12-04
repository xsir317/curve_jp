import type { DatabaseSync } from "node:sqlite";

const legacyLevels = ["N5", "N4", "N3"] as const;
const ledgerColumns = "user_id, kind, source, target_id, occurred_at, day, payload_json";
const keepFirstEvent = "ON CONFLICT (user_id, kind, source, target_id) DO NOTHING";
const sessionColumns = "user_id, scope, id, day, plan, cursor, feedback";
const updateSession = `ON CONFLICT (user_id, scope) DO UPDATE SET
  id = excluded.id, plan = excluded.plan, cursor = excluded.cursor, feedback = excluded.feedback,
  day = CASE WHEN excluded.id = formal_study_sessions.id THEN coalesce(excluded.day, formal_study_sessions.day)
    ELSE excluded.day END`;

function migrateLegacySession(database: DatabaseSync, level: typeof legacyLevels[number]) {
  const legacy = `${level.toLowerCase()}_study_sessions`;
  const values = (row: string) => `${row}.user_id, '${level}', ${row}.id, ${level === "N5" ? `${row}.day` : "NULL"},
    ${row}.plan, ${row}.cursor, ${row}.feedback`;
  const sync = `INSERT INTO formal_study_sessions (${sessionColumns}) VALUES (${values("NEW")}) ${updateSession};`;
  database.exec(`
    INSERT INTO formal_study_sessions (${sessionColumns}) SELECT ${values("legacy")} FROM ${legacy} AS legacy;

    CREATE TRIGGER ${legacy}_sync_insert AFTER INSERT ON ${legacy} BEGIN ${sync} END;
    CREATE TRIGGER ${legacy}_sync_update AFTER UPDATE ON ${legacy} BEGIN ${sync} END;
    CREATE TRIGGER ${legacy}_sync_delete AFTER DELETE ON ${legacy} BEGIN
      DELETE FROM formal_study_sessions WHERE user_id = OLD.user_id AND scope = '${level}';
    END;
  `);
}

function migrateLegacyMilestones(database: DatabaseSync, level: "N4" | "N3") {
  for (const [suffix, kind, id, timestamp] of [
    ["exposures", "study_card_encountered", "card_id", "seen_at"],
    ["lessons", "study_lesson_completed", "lesson_id", "completed_at"],
  ]) {
    const prefix = level.toLowerCase();
    const legacy = `${prefix}_study_${suffix}`;
    const values = (row: string) => `${row}.user_id, '${kind}', '${prefix}-study', ${row}.${id}, ${row}.${timestamp},
      date(${row}.${timestamp}, '+8 hours'), json_object('level', '${level}')`;
    database.exec(`
      INSERT INTO learner_event_log_v2 (${ledgerColumns})
        SELECT ${values("legacy")} FROM ${legacy} AS legacy WHERE true ${keepFirstEvent};

      CREATE TRIGGER ${legacy}_sync_insert AFTER INSERT ON ${legacy} BEGIN
        INSERT INTO learner_event_log_v2 (${ledgerColumns}) VALUES (${values("NEW")}) ${keepFirstEvent};
      END;
    `);
  }
}

export function migrateFormalStudy(database: DatabaseSync) {
  database.exec(`
    ALTER TABLE account_profiles ADD COLUMN formal_starting_level TEXT CHECK (formal_starting_level GLOB 'N[1-5]');

    CREATE TABLE formal_study_sessions (
      user_id TEXT NOT NULL,
      scope TEXT NOT NULL CHECK (scope = 'review' OR scope GLOB 'N[1-5]'),
      id TEXT NOT NULL,
      day TEXT,
      plan TEXT NOT NULL CHECK (json_valid(plan)),
      cursor INTEGER NOT NULL CHECK (cursor >= 0),
      feedback TEXT CHECK (feedback IS NULL OR json_valid(feedback)),
      PRIMARY KEY (user_id, scope),
      UNIQUE (scope, id)
    ) STRICT;

    CREATE TABLE formal_study_daily_plans (
      user_id TEXT NOT NULL,
      day TEXT NOT NULL,
      plan TEXT NOT NULL CHECK (json_valid(plan)),
      PRIMARY KEY (user_id, day)
    ) STRICT;

    CREATE TABLE formal_study_allocations_new (
      session_id TEXT PRIMARY KEY NOT NULL,
      user_id TEXT NOT NULL,
      day TEXT NOT NULL,
      level TEXT NOT NULL CHECK (level GLOB 'N[1-5]'),
      new_targets INTEGER NOT NULL CHECK (new_targets >= 0)
    ) STRICT;
    INSERT INTO formal_study_allocations_new SELECT session_id, user_id, day, level, new_targets FROM formal_study_allocations;
    DROP TABLE formal_study_allocations;
    ALTER TABLE formal_study_allocations_new RENAME TO formal_study_allocations;
    CREATE INDEX formal_study_allocations_user_day ON formal_study_allocations (user_id, day);
  `);

  // A v14 image can continue to save course sessions and completions during a rollback.
  for (const level of legacyLevels) migrateLegacySession(database, level);
  for (const level of ["N4", "N3"] as const) migrateLegacyMilestones(database, level);
}
