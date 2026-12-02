import type { DatabaseSync } from "node:sqlite";

export function migrateRegularMaterials(database: DatabaseSync) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS regular_materials (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES account_users(id) ON DELETE CASCADE,
      phase TEXT NOT NULL CHECK (phase IN ('generating', 'ready', 'failed', 'active', 'completed')),
      range_key TEXT NOT NULL,
      lease_token TEXT,
      available_until INTEGER NOT NULL,
      payload TEXT,
      audio BLOB,
      visible INTEGER NOT NULL DEFAULT 0 CHECK (visible IN (0, 1)),
      answers TEXT NOT NULL DEFAULT '[]',
      completed_day TEXT
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS regular_pending_by_user ON regular_materials(user_id)
      WHERE phase IN ('generating', 'ready', 'failed');
    CREATE UNIQUE INDEX IF NOT EXISTS regular_active_by_user ON regular_materials(user_id) WHERE phase = 'active';
    CREATE UNIQUE INDEX IF NOT EXISTS regular_completed_by_day ON regular_materials(user_id, completed_day)
      WHERE phase = 'completed';
  `);
}
