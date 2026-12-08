import type { DatabaseSync } from "node:sqlite";

export function migrateSupplementalStudy(database: DatabaseSync) {
  database.exec(`ALTER TABLE account_profiles ADD COLUMN supplemental_levels TEXT NOT NULL DEFAULT '[]'
    CHECK (json_valid(supplemental_levels) AND json_type(supplemental_levels) = 'array')`);
}
