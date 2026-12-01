import type { DatabaseSync } from "node:sqlite";

export function migrateKanaScript(database: DatabaseSync) {
  const column = database.prepare("SELECT 1 FROM pragma_table_info('learning_sessions') WHERE name = 'kana_script'");
  if (!column.get()) {
    database.exec(`ALTER TABLE learning_sessions ADD COLUMN kana_script TEXT NOT NULL DEFAULT 'hiragana'
      CHECK (kana_script IN ('hiragana', 'katakana'))`);
  }
  database.exec("CREATE INDEX IF NOT EXISTS learning_user_script_sessions ON learning_sessions(user_id, kana_script, day)");
}
