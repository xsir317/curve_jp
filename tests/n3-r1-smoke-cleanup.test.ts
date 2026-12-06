import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test, type TestContext } from "node:test";
import { openDatabase } from "../src/server/database.ts";
import { createV16StudyDatabase } from "./fixtures/study-bridge.ts";

const tool = fileURLToPath(new URL("../tools/cleanup-n3-r1-smoke.ts", import.meta.url));
const r1 = "5dc0ecf9dd6baaede41f6cceeaec6d61ef8c6ed5850dbe8f637e9b557704346c";
const question = "n3-c18796bfd9-01";
const smoke = "synthetic-user";
const other = "other-user";
const session = "synthetic-n3-session";

function fixture(context: TestContext, options: {
  legacyContext?: boolean; username?: string; responseMs?: number; owner?: string; occurredAt?: string; questionId?: string;
} = {}) {
  const dir = mkdtempSync(join(tmpdir(), "curve-r1-cleanup-"));
  const path = join(dir, "test.sqlite");
  const db = createV16StudyDatabase(path);
  context.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  const insertUser = db.prepare("INSERT INTO account_users VALUES (?, ?, ?, 'salt', 'hash')");
  const name = options.username ?? "ops-smoke-0123456789abcdef";
  insertUser.run(smoke, name, name);
  insertUser.run(other, "another-learner", "another-learner");
  const plan = JSON.stringify({ mode: "lesson", version: r1, steps: Array(6).fill({ kind: "question" }) });
  db.prepare("INSERT INTO formal_study_sessions VALUES (?, 'N3', ?, '2026-12-05', ?, 1, NULL)").run(options.owner ?? smoke, session, plan);
  db.prepare("INSERT INTO retired_n3_study_sessions VALUES (?, ?, ?, 1, NULL)").run(smoke, session, plan);
  const payload = JSON.stringify({ sessionId: session, contentVersion: r1, correct: true, responseMs: options.responseMs ?? 700,
    questionId: options.questionId ?? (options.legacyContext ? undefined : question), evidence: { context: `n3-study:${question}` } });
  db.prepare(`INSERT INTO learner_event_log_v2 (user_id, kind, source, target_id, occurred_at, day, payload_json)
    VALUES (?, 'attempt', 'n3-study', 'synthetic-attempt', ?, '2026-12-05', ?)`)
    .run(smoke, options.occurredAt ?? "2026-12-04T16:17:00.000Z", payload);
  for (const id of [smoke, other]) {
    db.prepare("INSERT INTO account_invites VALUES (?, ?)").run(`invite-${id}`, id);
    db.prepare("INSERT INTO account_sessions VALUES (?, ?, 123)").run(`token-${id}`, id);
    db.prepare("INSERT INTO account_profiles (user_id, goals, minutes, domains) VALUES (?, '[\"jlpt\"]', 10, '[]')").run(id);
    db.prepare("INSERT INTO formal_study_daily_plans VALUES (?, '2026-12-05', '{}')").run(id);
    db.prepare("INSERT INTO formal_study_allocations VALUES (?, ?, '2026-12-05', 'N3', 3)").run(`allocation-${id}`, id);
    db.prepare("INSERT INTO regular_materials (id, user_id, phase, range_key, available_until) VALUES (?, ?, 'ready', 'fixture', 0)").run(`reading-${id}`, id);
    db.prepare("INSERT INTO regular_practice_responses VALUES (?, 'draft', 'fixture', 'lease', 0, NULL)").run(`reading-${id}`);
    db.prepare("INSERT INTO retired_n3_study_exposures VALUES (?, 'card', '2026-12-05')").run(id);
    db.prepare("INSERT INTO retired_n3_study_lessons VALUES (?, 'lesson', '2026-12-05')").run(id);
    db.prepare("INSERT INTO learner_event_log_v2 (user_id, kind, source, target_id, payload_json) VALUES (?, 'concept_checkpoint', 'starter', 'fixture', '{}')").run(id);
  }
  db.exec("INSERT INTO account_invites VALUES ('unused', NULL)");
  return { path, db };
}

function run(path: string, ...options: string[]) {
  return spawnSync(process.execPath, [tool, "--database", path, ...options], { encoding: "utf8" });
}

test("N3 r1 定点清理预览不写入且仅披露计数，执行后保留其他账号及邀请码的状态", (context) => {
  const { path, db } = fixture(context);
  const preview = run(path);
  assert.equal(preview.status, 0, preview.stderr);
  const report = JSON.parse(preview.stdout);
  assert.equal(report.status, "ready");
  assert.equal(report.rows.learner_event_log_v2, 2);
  assert.equal(report.rows.account_invites, 1);
  assert.equal(report.rows.regular_practice_responses, 1);
  assert.doesNotMatch(preview.stdout, /ops-smoke|synthetic-user|another-learner|n3-c18796bfd9-01/u);
  assert.equal(db.prepare("SELECT count(*) AS rows FROM account_users").get()?.rows, 2);

  const operation = run(path, "--apply");
  assert.equal(operation.status, 0, operation.stderr);
  assert.deepEqual(JSON.parse(operation.stdout), { ...report, status: "deleted" });
  assert.deepEqual(db.prepare("SELECT id FROM account_users").all().map(({ id }) => id), [other]);
  assert.deepEqual(db.prepare("SELECT code_hash, redeemed_by FROM account_invites ORDER BY code_hash").all().map((row) => ({ ...row })),
    [{ code_hash: `invite-${other}`, redeemed_by: other }, { code_hash: "unused", redeemed_by: null }]);
  assert.equal(db.prepare("SELECT count(*) AS rows FROM regular_practice_responses").get()?.rows, 1);
  assert.equal(db.prepare("SELECT count(*) AS rows FROM retired_n3_study_sessions").get()?.rows, 0);
  assert.equal(db.prepare("SELECT count(*) AS rows FROM learner_event_log_v2").get()?.rows, 1);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  const repeat = run(path, "--apply");
  assert.equal(repeat.status, 0, repeat.stderr);
  assert.equal(JSON.parse(repeat.stdout).status, "no_target");
});

test("无显式题号的旧作答只按当前证据规则匹配上下文", (context) => {
  const { path } = fixture(context, { legacyContext: true });
  const preview = run(path);
  assert.equal(preview.status, 0, preview.stderr);
  assert.equal(JSON.parse(preview.stdout).status, "ready");
});

test("候选账号、作答指纹或会话归属不符时拒绝任何删除", async (context) => {
  for (const [label, options] of [
    ["looks-like-another-learner", { username: "ops-smoke-wrong" }],
    ["different-attempt", { responseMs: 701 }],
    ["different-session-owner", { owner: other }],
    ["outside-release-window", { occurredAt: "2026-12-04T16:14:59.999Z" }],
    ["explicit-question-takes-precedence", { questionId: "different-question" }],
  ] as const) {
    await context.test(label, (subtest) => {
      const { path, db } = fixture(subtest, options);
      const result = run(path, "--apply");
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /不符合.*清理条件/u);
      assert.equal(db.prepare("SELECT count(*) AS rows FROM account_users").get()?.rows, 2);
      assert.equal(db.prepare("SELECT count(*) AS rows FROM account_invites").get()?.rows, 3);
    });
  }
});

test("跨账号的旧学习外键阻止删除，并回滚在此之前删除的兑换记录", (context) => {
  const { path, db } = fixture(context);
  db.prepare(`INSERT INTO learning_sessions (id, user_id, day, mode, steps_json, step_count)
    VALUES ('synthetic-kana-session', ?, '2026-12-05', 'daily', '[]', 1)`).run(smoke);
  db.prepare(`INSERT INTO learning_answers (user_id, session_id, question_id, response_ms)
    VALUES (?, 'synthetic-kana-session', 'other-answer', 12)`).run(other);

  const result = run(path, "--apply");
  assert.notEqual(result.status, 0);
  assert.equal(result.stdout, "");
  assert.equal(db.prepare("SELECT count(*) AS rows FROM account_invites").get()?.rows, 3);
  assert.equal(db.prepare("SELECT count(*) AS rows FROM regular_practice_responses").get()?.rows, 2);
  assert.equal(db.prepare("SELECT count(*) AS rows FROM account_users").get()?.rows, 2);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
});

test("无法确认可删除范围时返回失败且不触及其他行", (context) => {
  const { path, db } = fixture(context);
  db.exec("CREATE TABLE unknown_learner_state (user_id TEXT NOT NULL) STRICT");
  const result = run(path, "--apply");
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /表结构.*不符/u);
  assert.equal(db.prepare("SELECT count(*) AS rows FROM account_users").get()?.rows, 2);
});

test("符合旧清理条件的账号在较新的学员库上不允许删除", (context) => {
  const { path } = fixture(context);
  using upgraded = openDatabase(path);
  const result = run(path, "--apply");
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /表结构.*不符/u);
  assert.equal(upgraded.prepare("SELECT count(*) AS rows FROM account_users").get()?.rows, 2);
  assert.equal(upgraded.prepare("SELECT count(*) AS rows FROM account_invites").get()?.rows, 3);
});
