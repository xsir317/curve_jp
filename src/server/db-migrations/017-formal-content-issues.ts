import type { DatabaseSync } from "node:sqlite";

export function migrateFormalContentIssues(database: DatabaseSync) {
  database.exec(`
    CREATE TABLE formal_content_issue_reports (
      id INTEGER PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES account_users(id) ON DELETE CASCADE,
      level TEXT NOT NULL CHECK (level IN ('N5', 'N4', 'N3', 'N2', 'N1')),
      content_version TEXT,
      lesson_id TEXT,
      card_id TEXT NOT NULL,
      question_id TEXT,
      session_id TEXT NOT NULL,
      step_id TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('audio', 'text', 'other')),
      note TEXT NOT NULL CHECK (length(note) <= 200),
      reported_at TEXT NOT NULL,
      UNIQUE (user_id, session_id, step_id, kind)
    ) STRICT;
  `);
}
