import type { DatabaseSync } from "node:sqlite";

export function legacyStudyBridgeEnabled(database: DatabaseSync) {
  // The transition image can be run on the same volume after migration 016.
  return Number(database.prepare("PRAGMA user_version").get()?.user_version) < 16;
}
