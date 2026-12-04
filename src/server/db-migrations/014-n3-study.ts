import type { DatabaseSync } from "node:sqlite";

export function migrateN3Study(database: DatabaseSync) {
  database.exec(`
    CREATE TABLE n3_study_sessions (
      user_id TEXT PRIMARY KEY NOT NULL,
      id TEXT UNIQUE NOT NULL,
      plan TEXT NOT NULL CHECK (json_valid(plan)),
      cursor INTEGER NOT NULL CHECK (cursor >= 0),
      feedback TEXT CHECK (feedback IS NULL OR json_valid(feedback))
    ) STRICT;

    CREATE TABLE n3_study_exposures (
      user_id TEXT NOT NULL,
      card_id TEXT NOT NULL,
      seen_at TEXT NOT NULL,
      PRIMARY KEY (user_id, card_id)
    ) STRICT;

    CREATE TABLE n3_study_lessons (
      user_id TEXT NOT NULL,
      lesson_id TEXT NOT NULL,
      completed_at TEXT NOT NULL,
      PRIMARY KEY (user_id, lesson_id)
    ) STRICT;

    CREATE TABLE formal_study_allocations_new (
      session_id TEXT PRIMARY KEY NOT NULL,
      user_id TEXT NOT NULL,
      day TEXT NOT NULL,
      level TEXT NOT NULL CHECK (level IN ('N5', 'N4', 'N3')),
      new_targets INTEGER NOT NULL CHECK (new_targets >= 0)
    ) STRICT;
    INSERT INTO formal_study_allocations_new (session_id, user_id, day, level, new_targets)
      SELECT session_id, user_id, day, level, new_targets FROM formal_study_allocations;
    DROP TABLE formal_study_allocations;
    ALTER TABLE formal_study_allocations_new RENAME TO formal_study_allocations;
    CREATE INDEX formal_study_allocations_user_day ON formal_study_allocations (user_id, day);
  `);
}
