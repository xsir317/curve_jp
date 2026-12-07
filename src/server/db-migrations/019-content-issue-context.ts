import type { DatabaseSync } from "node:sqlite";

export function migrateContentIssueContext(database: DatabaseSync) {
  database.exec(`
    ALTER TABLE content_issue_reports ADD COLUMN context_json TEXT CHECK (json_type(context_json) = 'object');
    ALTER TABLE formal_content_issue_reports ADD COLUMN context_json TEXT CHECK (json_type(context_json) = 'object');
  `);
}
