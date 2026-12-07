import type { DatabaseSync } from "node:sqlite";

export function migrateAdvancedElectives(database: DatabaseSync) {
  database.exec(`
    ALTER TABLE account_profiles ADD COLUMN include_advanced_electives INTEGER NOT NULL DEFAULT 0
      CHECK (include_advanced_electives IN (0, 1));

    CREATE TABLE formal_study_elective_sessions (
      user_id TEXT NOT NULL REFERENCES account_users(id) ON DELETE CASCADE,
      scope TEXT NOT NULL CHECK (scope IN ('N1', 'N2')),
      id TEXT NOT NULL,
      day TEXT NOT NULL,
      plan TEXT NOT NULL CHECK (json_valid(plan)),
      cursor INTEGER NOT NULL CHECK (cursor >= 0),
      feedback TEXT CHECK (feedback IS NULL OR json_valid(feedback)),
      PRIMARY KEY (user_id, scope),
      UNIQUE (scope, id)
    ) STRICT;
  `);
}
