import { statSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";

const r1 = "5dc0ecf9dd6baaede41f6cceeaec6d61ef8c6ed5850dbe8f637e9b557704346c";
const question = "n3-c18796bfd9-01";
const smokeName = /^ops-smoke-[0-9a-f]{16}$/u;
const windowStart = Date.parse("2026-12-04T16:15:00Z");
const windowEnd = Date.parse("2026-12-04T16:19:00Z");
const eligibleDatabaseVersion = 16;

// Delete children before parents. Every predicate is fixed and takes just the verified account ID.
const targets = [
  ["regular_practice_responses", "material_id IN (SELECT id FROM regular_materials WHERE user_id = ?)"],
  ["account_invites", "redeemed_by = ?"],
  ...[
    "learning_answers", "learning_sessions", "starter_study_answers", "starter_word_checkpoints", "starter_study_progress",
    "starter_review_sessions", "kana_audio_deliveries", "regular_materials", "content_issue_reports", "learner_event_log_v2",
    "formal_study_allocations", "formal_study_daily_plans", "formal_study_sessions", "retired_learner_event_log",
    "retired_n3_study_exposures", "retired_n3_study_lessons", "retired_n3_study_sessions", "retired_n4_study_exposures",
    "retired_n4_study_lessons", "retired_n4_study_sessions", "retired_n5_study_sessions", "account_sessions", "account_profiles",
  ].map((table) => [table, "user_id = ?"] as const),
  ["account_users", "id = ?"],
] as const;

class CleanupError extends Error {}

function checkSchema(db: DatabaseSync) {
  const expectedTables = new Set<string>(targets.map(([table]) => table));
  const schema = db.prepare("SELECT name, type FROM sqlite_schema WHERE type IN ('table', 'trigger', 'view') AND name NOT GLOB 'sqlite_*'").all();
  if (db.prepare("PRAGMA user_version").get()?.user_version !== eligibleDatabaseVersion || schema.length !== expectedTables.size ||
      schema.some(({ name, type }) => type !== "table" || !expectedTables.has(String(name)))) {
    throw new CleanupError("学员库表结构与已验收的 v16 不符。");
  }
}

function checkForeignKeys(db: DatabaseSync) {
  if (db.prepare("PRAGMA foreign_keys").get()?.foreign_keys !== 1 || db.prepare("PRAGMA foreign_key_check").get()) {
    throw new CleanupError("外键检查不通过，未完成清理。");
  }
}

function unexpectedTarget(): never {
  throw new CleanupError("发现的 N3 r1 记录不符合唯一验收账号的清理条件。");
}

function findTarget(db: DatabaseSync): string | undefined {
  const events = db.prepare(`
    SELECT user_id, kind, occurred_at, json_extract(payload_json, '$.sessionId') AS session_id,
      json_extract(payload_json, '$.questionId') AS question_id, json_extract(payload_json, '$.evidence.context') AS context,
      json_type(payload_json, '$.correct') AS correct_type, json_extract(payload_json, '$.responseMs') AS response_ms
    FROM learner_event_log_v2 WHERE source = 'n3-study' AND json_extract(payload_json, '$.contentVersion') = ?
  `).all(r1);
  const canonical = db.prepare(`
    SELECT user_id, scope, id, cursor, json_array_length(plan, '$.steps') AS steps,
      json_extract(plan, '$.version') AS version
    FROM formal_study_sessions
    WHERE json_extract(plan, '$.version') = ? OR EXISTS (
      SELECT 1 FROM json_each(plan, '$.steps') AS step WHERE json_extract(step.value, '$.question.contentVersion') = ?
    )
  `).all(r1, r1);
  const archive = db.prepare(`
    SELECT user_id FROM retired_n3_study_sessions
    WHERE json_extract(plan, '$.version') = ? OR EXISTS (
      SELECT 1 FROM json_each(plan, '$.steps') AS step WHERE json_extract(step.value, '$.question.contentVersion') = ?
    )
  `).all(r1, r1);
  if (events.length === 0 && canonical.length === 0 && archive.length === 0) return;
  if (events.length !== 1 || canonical.length !== 1) unexpectedTarget();

  const [event] = events;
  const [session] = canonical;
  const userId = event.user_id;
  if (typeof userId !== "string") unexpectedTarget();
  const account = db.prepare("SELECT username_key FROM account_users WHERE id = ?").get(userId);
  const time = typeof event.occurred_at === "string" ? Date.parse(event.occurred_at) : NaN;
  const questionId = event.question_id ?? (event.context === `n3-study:${question}` ? question : undefined);
  const matchingUser = typeof account?.username_key === "string" && smokeName.test(account.username_key);
  const matchingAttempt = event.kind === "attempt" && questionId === question && event.correct_type === "true" &&
    event.response_ms === 700 && time >= windowStart && time < windowEnd;
  const matchingSession = session.user_id === userId && session.scope === "N3" && session.version === r1 &&
    typeof event.session_id === "string" && session.id === event.session_id &&
    typeof session.cursor === "number" && typeof session.steps === "number" && session.cursor < session.steps;
  if (!matchingUser || !matchingAttempt || !matchingSession || archive.some(({ user_id }) => user_id !== userId)) unexpectedTarget();
  return userId;
}

function countRows(db: DatabaseSync, table: string, condition: string, userId: string) {
  return Number(db.prepare(`SELECT count(*) AS total FROM ${table} WHERE ${condition}`).get(userId)?.total);
}

function cleanup(db: DatabaseSync, apply: boolean) {
  db.exec(apply ? "BEGIN IMMEDIATE" : "BEGIN");
  try {
    checkSchema(db);
    checkForeignKeys(db);
    const userId = findTarget(db);
    if (userId === undefined) {
      db.exec("COMMIT");
      return { status: "no_target", rows: {} };
    }
    const rows = Object.fromEntries(targets.map(([table, condition]) => [table, countRows(db, table, condition, userId)]));
    if (apply) {
      const totalRows = (table: string) => Number(db.prepare(`SELECT count(*) AS total FROM ${table}`).get()?.total);
      const before = new Map(targets.map(([table]) => [table, totalRows(table)]));
      for (const [table, condition] of targets) {
        const result = db.prepare(`DELETE FROM ${table} WHERE ${condition}`).run(userId);
        if (Number(result.changes) !== rows[table]) throw new CleanupError("删除行数与预览范围不符。");
      }
      for (const [table] of targets) {
        if (before.get(table) !== totalRows(table) + rows[table]) throw new CleanupError("其他记录的数量发生变化。");
      }
      if (targets.some(([table, condition]) => countRows(db, table, condition, userId) !== 0) || findTarget(db) !== undefined) {
        throw new CleanupError("清理后仍有目标账号或 r1 记录残留。");
      }
      checkForeignKeys(db);
    }
    db.exec("COMMIT");
    return { status: apply ? "deleted" : "ready", rows };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

try {
  const { values } = parseArgs({ options: { database: { type: "string" }, apply: { type: "boolean" } } });
  if (!values.database) throw new CleanupError("用法：node tools/cleanup-n3-r1-smoke.ts --database=学习库路径 [--apply]");
  if (!statSync(values.database).isFile()) throw new CleanupError("请指定现有的学员库文件。");
  using db = new DatabaseSync(values.database, { readOnly: !values.apply, enableForeignKeyConstraints: true });
  db.exec("PRAGMA busy_timeout = 5000");
  process.stdout.write(`${JSON.stringify(cleanup(db, values.apply ?? false))}\n`);
} catch (error) {
  process.stderr.write(`${error instanceof CleanupError ? error.message : "SQLite 清理操作失败，未报告成功。"}\n`);
  process.exitCode = 1;
}
