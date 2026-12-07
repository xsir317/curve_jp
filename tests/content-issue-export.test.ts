import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { openDatabase } from "../src/server/database.ts";
import { Accounts } from "../src/server/accounts.ts";

test("反馈按两张表独立增量读取，游标失效时停止", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "curve-issue-export-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const file = join(directory, "learner.sqlite");
  using db = openDatabase(file);
  const accounts = new Accounts(db);
  const { userId } = accounts.register({ username: "feedback-fixture", password: "fixture-password", inviteCode: accounts.createInvite() });
  const stamp = "2026-12-08T00:00:00.000Z";
  const add = (stepId: string, time = stamp) => db.prepare(`
    INSERT INTO formal_content_issue_reports (user_id, level, lesson_id, card_id, session_id, step_id, kind, note, reported_at)
    VALUES (?, 'N2', 'lesson', 'card', 'session-private', ?, 'text', '用词核对', ?)
  `).run(userId, stepId, time);
  db.prepare(`INSERT INTO content_issue_reports (user_id, lesson_id, lesson_version, step, kind, target_ids_json, note, reported_at)
    VALUES (?, 'starter.04', 1, 'read', 'other', '["example"]', '测试', ?)`).run(userId, stamp);
  const args = (cursor: object) => ["tools/export-content-issues.mjs", file, Buffer.from(JSON.stringify(cursor)).toString("base64")];
  const read = (cursor: object) => JSON.parse(execFileSync(process.execPath, args(cursor), { encoding: "utf8" }));
  const empty = { starter: null, formal: null };
  add("step-1");
  const initial = read(empty);
  assert.deepEqual(initial.cursor, { starter: { id: 1, reportedAt: stamp }, formal: { id: 1, reportedAt: stamp } });
  assert.deepEqual(initial.reports.map(({ reference }: { reference: string }) => reference), ["starter:1", "formal:1"]);
  assert.deepEqual(initial.reports[0].targetIds, ["example"]);
  assert.doesNotMatch(JSON.stringify(initial), /session-private|feedback-fixture|user_id/u);
  assert.deepEqual(read(initial.cursor), { cursor: initial.cursor, reports: [] });
  add("step-2");
  db.prepare("UPDATE formal_content_issue_reports SET context_json = ? WHERE id = 2")
    .run(JSON.stringify({ step: { kind: "question", prompt: "读法？" }, input: { submitted: "ほん" } }));
  assert.deepEqual(read(initial.cursor).reports.map(({ reference }: { reference: string }) => reference), ["formal:2"]);
  assert.deepEqual(read(initial.cursor).reports[0].context.input, { submitted: "ほん" });
  db.prepare("DELETE FROM formal_content_issue_reports WHERE id >= 1").run();
  add("step-reused", "2026-12-08T00:01:00.000Z");
  const stale = spawnSync(process.execPath, args(initial.cursor), { encoding: "utf8" });
  assert.notEqual(stale.status, 0);
  assert.match(stale.stderr, /游标失效/u);
  assert.equal(stale.stdout, "");
});
