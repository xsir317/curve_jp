import type { DatabaseSync } from "node:sqlite";

export function migrateStudyVersions(database: DatabaseSync) {
  database.exec(`
    ALTER TABLE learner_event_log ADD COLUMN content_version TEXT;
    ALTER TABLE learner_event_log ADD COLUMN audio_versions_json TEXT;

    CREATE TABLE kana_audio_deliveries (
      user_id TEXT NOT NULL,
      question_id TEXT NOT NULL,
      version TEXT NOT NULL,
      PRIMARY KEY (user_id, question_id, version)
    ) STRICT;
  `);
}
