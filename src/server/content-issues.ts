import type { DatabaseSync } from "node:sqlite";
import type { ContentIssueInput } from "../domain/content-issue.ts";
import type { FormalStudyLevel } from "../domain/formal-study.ts";
import { getDatabase } from "./database.ts";
import { getStarterStudy } from "./starter-study.ts";

export const contentIssueKinds = ["audio", "text", "other"] as const;

type ContentIssue = {
  kind: (typeof contentIssueKinds)[number];
  note?: string;
  input?: ContentIssueInput;
};

type SnapshotTarget = { context: object; acceptsInput: boolean };
type FormalContentTarget = SnapshotTarget & {
  level: FormalStudyLevel;
  contentVersion?: string;
  lessonId?: string;
  cardId: string;
  questionId?: string;
};

function snapshot({ context, acceptsInput }: SnapshotTarget, input?: ContentIssueInput) {
  return JSON.stringify({ ...context,
    ...(acceptsInput && (input?.submitted !== undefined || input?.draft !== undefined) && { input }) });
}

export class ContentIssueError extends Error {}

class ContentIssues {
  readonly #database: DatabaseSync;

  constructor(database: DatabaseSync) {
    this.#database = database;
  }

  recordStarter(user: string, input: ContentIssue & { lessonId: string; version: number }) {
    const { lessonId, version, kind, note = "" } = input;
    const starter = getStarterStudy();
    return this.#record(() => {
      const target = starter.currentReportTarget(user, lessonId, version);
      if (!target) throw new ContentIssueError("课程步骤已切换，请回到当前步骤后再提交。");
      const { step, targetIds } = target;
      return this.#database.prepare(`
        INSERT INTO content_issue_reports (user_id, lesson_id, lesson_version, step, kind, target_ids_json, note, reported_at, context_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (user_id, lesson_id, lesson_version, kind) DO NOTHING
      `).run(user, lessonId, version, step, kind, JSON.stringify(targetIds), note, new Date().toISOString(), snapshot(target, input.input)).changes !== 0;
    });
  }

  recordFormal(user: string, { sessionId, stepId, kind, note = "", input }: ContentIssue & { sessionId: string; stepId: string },
    resolveTarget: () => FormalContentTarget | undefined) {
    return this.#record(() => {
      const target = resolveTarget();
      if (!target) throw new ContentIssueError("课程步骤已切换，请回到当前步骤后再提交。");
      return this.#database.prepare(`
        INSERT INTO formal_content_issue_reports
          (user_id, level, content_version, lesson_id, card_id, question_id, session_id, step_id, kind, note, reported_at, context_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (user_id, session_id, step_id, kind) DO NOTHING
      `).run(user, target.level, target.contentVersion ?? null, target.lessonId ?? null, target.cardId, target.questionId ?? null,
        sessionId, stepId, kind, note, new Date().toISOString(), snapshot(target, input)).changes !== 0;
    });
  }

  #record(write: () => boolean) {
    this.#database.exec("BEGIN IMMEDIATE");
    try {
      const created = write();
      this.#database.exec("COMMIT");
      return created;
    } catch (error) {
      this.#database.exec("ROLLBACK");
      throw error;
    }
  }
}

let issues: ContentIssues | undefined;

export function getContentIssues() {
  return issues ??= new ContentIssues(getDatabase());
}
