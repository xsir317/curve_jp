import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { migrateDatabase } from "./migrations.ts";

export function openDatabase(filename: string): DatabaseSync {
  const path = filename === ":memory:" ? filename : resolve(filename);
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });

  const database = new DatabaseSync(path);
  try {
    database.exec("PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;");
    database.exec("BEGIN IMMEDIATE;");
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
