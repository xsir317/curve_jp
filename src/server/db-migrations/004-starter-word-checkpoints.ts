import type { DatabaseSync } from "node:sqlite";

export function migrateStarterWordCheckpoints(database: DatabaseSync) {
  database.exec(`
    CREATE TABLE starter_word_checkpoints (
      user_id TEXT NOT NULL,
      lesson_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      word_id TEXT NOT NULL,
      phase TEXT NOT NULL CHECK (phase IN ('read', 'word', 'word-result')),
      incorrect INTEGER NOT NULL CHECK (incorrect IN (0, 1)),
      PRIMARY KEY (user_id, lesson_id),
      FOREIGN KEY (user_id, lesson_id) REFERENCES starter_study_progress(user_id, lesson_id) ON DELETE CASCADE
    ) STRICT;
  `);
}
