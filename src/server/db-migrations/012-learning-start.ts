import type { DatabaseSync } from "node:sqlite";

export function migrateLearningStart(database: DatabaseSync) {
  database.exec(`
    ALTER TABLE account_profiles ADD COLUMN starting_level TEXT
    CHECK (starting_level IN ('beginner', 'N5', 'N4'));
  `);
}
