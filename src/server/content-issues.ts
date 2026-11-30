import type { DatabaseSync } from "node:sqlite";
import { getDatabase } from "./database.ts";
import { getStarterStudy, type StarterStudy } from "./starter-study.ts";

export const contentIssueKinds = ["audio", "text", "other"] as const;

type ContentIssue = {
  lessonId: string;
  version: number;
  kind: (typeof contentIssueKinds)[number];
  note?: string;
};

export class ContentIssueError extends Error {}

class ContentIssues {
  readonly #database: DatabaseSync;
  readonly #starter: StarterStudy;

  constructor(database: DatabaseSync, starter: StarterStudy) {
    this.#database = database;
    this.#starter = starter;
    database.exec(`
      CREATE TABLE IF NOT EXISTS content_issue_reports (
        id INTEGER PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES account_users(id) ON DELETE CASCADE,
        lesson_id TEXT NOT NULL,
        lesson_version INTEGER NOT NULL CHECK (lesson_version >= 0),
        step TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('audio', 'text', 'other')),
        target_ids_json TEXT NOT NULL,
        note TEXT NOT NULL CHECK (length(note) <= 200),
        reported_at TEXT NOT NULL,
        UNIQUE (user_id, lesson_id, lesson_version, kind)
      ) STRICT;
    `);
  }

  recordStarter(user: string, input: ContentIssue) {
    const { lessonId, version, kind, note = "" } = input;
    this.#database.exec("BEGIN IMMEDIATE");
    try {
      const target = this.#starter.currentReportTarget(user, lessonId, version);
      if (!target) throw new ContentIssueError("课程步骤已切换，请回到当前步骤后再提交。");
      const { step, targetIds } = target;
      const result = this.#database.prepare(`
        INSERT INTO content_issue_reports (user_id, lesson_id, lesson_version, step, kind, target_ids_json, note, reported_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (user_id, lesson_id, lesson_version, kind) DO NOTHING
      `).run(user, lessonId, version, step, kind, JSON.stringify(targetIds), note, new Date().toISOString());
      this.#database.exec("COMMIT");
      return result.changes !== 0;
    } catch (error) {
      this.#database.exec("ROLLBACK");
      throw error;
    }
  }
}

let issues: ContentIssues | undefined;

export function getContentIssues() {
  return issues ??= new ContentIssues(getDatabase(), getStarterStudy());
}
