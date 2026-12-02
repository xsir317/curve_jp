import type { DatabaseSync } from "node:sqlite";

export function migrateRegularPractice(database: DatabaseSync) {
  database.exec(`
    CREATE TABLE regular_practice_responses (
      material_id TEXT NOT NULL REFERENCES regular_materials(id) ON DELETE CASCADE,
      action TEXT NOT NULL CHECK (action IN ('draft', 'revision', 'followup')),
      context_key TEXT NOT NULL,
      lease_token TEXT NOT NULL,
      lease_until INTEGER NOT NULL,
      result_json TEXT CHECK (result_json IS NULL OR json_valid(result_json)),
      PRIMARY KEY (material_id, action)
    ) STRICT;
  `);
}
