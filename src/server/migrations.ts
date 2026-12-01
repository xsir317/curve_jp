import type { DatabaseSync } from "node:sqlite";
import { catchUpLearnerEvents } from "./learner-events.ts";

export function migrateDatabase(database: DatabaseSync) {
  const row = database.prepare("PRAGMA user_version").get();
  if (Number(row?.user_version) < 1) {
    const hasActivitySetting = database.prepare(`
      SELECT 1 FROM pragma_table_info('account_profiles') WHERE name = 'show_learning_activity'
    `).get();
    if (!hasActivitySetting) {
      database.exec(`
        ALTER TABLE account_profiles ADD COLUMN show_learning_activity INTEGER NOT NULL DEFAULT 0
          CHECK (show_learning_activity IN (0, 1))
      `);
    }
    database.exec("PRAGMA user_version = 1");
  }

  // Older application builds still write their original tables after a rollback.
  catchUpLearnerEvents(database);
}
