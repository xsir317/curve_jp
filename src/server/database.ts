import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { migrateDatabase } from "./migrations.ts";

const accountSchema = `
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
    domains TEXT NOT NULL
  ) STRICT;
`;

export function openDatabase(filename: string): DatabaseSync {
  const path = filename === ":memory:" ? filename : resolve(filename);
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });

  const database = new DatabaseSync(path);
  try {
    database.exec("PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;");
    database.exec("BEGIN IMMEDIATE;");
    database.exec(accountSchema);
    migrateDatabase(database);
    database.exec("COMMIT;");
    return database;
  } catch (error) {
    database.close();
    throw error;
  }
}

let appDatabase: DatabaseSync | undefined;

export function getDatabase(): DatabaseSync {
  appDatabase ??= openDatabase(process.env.CURVE_DB_PATH || "data/curve.sqlite");
  return appDatabase;
}
