import type { DatabaseSync } from "node:sqlite";

export function migrateN4Study(database: DatabaseSync) {
  database.exec(`
    CREATE TABLE n4_study_sessions (
      user_id TEXT PRIMARY KEY NOT NULL,
      id TEXT UNIQUE NOT NULL,
      plan TEXT NOT NULL CHECK (json_valid(plan)),
      cursor INTEGER NOT NULL CHECK (cursor >= 0),
      feedback TEXT CHECK (feedback IS NULL OR json_valid(feedback))
    ) STRICT;

    CREATE TABLE n4_study_exposures (
      user_id TEXT NOT NULL,
      card_id TEXT NOT NULL,
      seen_at TEXT NOT NULL,
      PRIMARY KEY (user_id, card_id)
    ) STRICT;

    CREATE TABLE n4_study_lessons (
      user_id TEXT NOT NULL,
      lesson_id TEXT NOT NULL,
      completed_at TEXT NOT NULL,
      PRIMARY KEY (user_id, lesson_id)
    ) STRICT;
  `);
}
