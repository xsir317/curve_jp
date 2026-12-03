import type { DatabaseSync } from "node:sqlite";

export function migrateN5StudySessions(database: DatabaseSync) {
  database.exec(`
    CREATE TABLE n5_study_sessions (
      user_id TEXT PRIMARY KEY NOT NULL,
      id TEXT UNIQUE NOT NULL,
      day TEXT NOT NULL,
      plan TEXT NOT NULL CHECK (json_valid(plan)),
      cursor INTEGER NOT NULL CHECK (cursor >= 0),
      feedback TEXT CHECK (feedback IS NULL OR json_valid(feedback))
    ) STRICT;
  `);
}
