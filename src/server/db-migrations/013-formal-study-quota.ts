import type { DatabaseSync } from "node:sqlite";

export function migrateFormalStudyQuota(database: DatabaseSync) {
  database.exec(`
    CREATE TABLE formal_study_allocations (
      session_id TEXT PRIMARY KEY NOT NULL,
      user_id TEXT NOT NULL,
      day TEXT NOT NULL,
      level TEXT NOT NULL CHECK (level IN ('N5', 'N4')),
      new_targets INTEGER NOT NULL CHECK (new_targets >= 0)
    ) STRICT;
    CREATE INDEX formal_study_allocations_user_day ON formal_study_allocations (user_id, day);
  `);
}
