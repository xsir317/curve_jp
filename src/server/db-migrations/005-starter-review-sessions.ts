import type { DatabaseSync } from "node:sqlite";

export function migrateStarterReviewSessions(database: DatabaseSync) {
  database.exec(`
    CREATE TABLE starter_review_sessions (
      user_id TEXT PRIMARY KEY NOT NULL,
      id TEXT UNIQUE NOT NULL,
      questions_json TEXT NOT NULL,
      cursor INTEGER NOT NULL CHECK (cursor >= 0),
      feedback_json TEXT
    ) STRICT;
  `);
}
