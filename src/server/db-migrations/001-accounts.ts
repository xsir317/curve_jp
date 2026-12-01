import type { DatabaseSync } from "node:sqlite";

export function migrateAccounts(database: DatabaseSync) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS account_users (
      id TEXT PRIMARY KEY NOT NULL,
      username TEXT NOT NULL,
      username_key TEXT NOT NULL UNIQUE,
      password_salt TEXT NOT NULL,
      password_hash TEXT NOT NULL
    ) STRICT;

    CREATE TABLE IF NOT EXISTS account_invites (
      code_hash TEXT PRIMARY KEY NOT NULL,
      redeemed_by TEXT REFERENCES account_users(id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS account_sessions (
      token_hash TEXT PRIMARY KEY NOT NULL,
      user_id TEXT NOT NULL REFERENCES account_users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    ) STRICT;

    CREATE TABLE IF NOT EXISTS account_profiles (
      user_id TEXT PRIMARY KEY NOT NULL REFERENCES account_users(id) ON DELETE CASCADE,
      goals TEXT NOT NULL,
      minutes INTEGER NOT NULL CHECK (minutes BETWEEN 1 AND 1440),
      domains TEXT NOT NULL,
      show_learning_activity INTEGER NOT NULL DEFAULT 0 CHECK (show_learning_activity IN (0, 1))
    ) STRICT;
  `);

  const optionalSetting = database.prepare(`
    SELECT 1 FROM pragma_table_info('account_profiles') WHERE name = 'show_learning_activity'
  `).get();
  if (!optionalSetting) {
    database.exec(`
      ALTER TABLE account_profiles ADD COLUMN show_learning_activity INTEGER NOT NULL DEFAULT 0
      CHECK (show_learning_activity IN (0, 1))
    `);
  }
}
