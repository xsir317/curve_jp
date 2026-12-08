import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { openDatabase } from "../src/server/database.ts";
import { createV16StudyDatabase } from "./fixtures/study-bridge.ts";

test("已退役桥接的 v16 学员库升级后保留起步课报错", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "curve-no-bridge-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, "curve.sqlite");
  const before = createV16StudyDatabase(path);
  assert.equal(before.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'learner_event_log'").get(), undefined);
  before.exec(`
    INSERT INTO account_users VALUES ('learner', 'learner', 'learner', '', '');
    INSERT INTO content_issue_reports (user_id, lesson_id, lesson_version, step, kind, target_ids_json, note, reported_at)
    VALUES ('learner', 'starter.01', 1, 'read', 'text', '[]', '原有反馈', '2026-12-06T03:00:00Z');
  `);
  before.close();

  using after = openDatabase(path);
  assert.equal(after.prepare("PRAGMA user_version").get()?.user_version, 20);
  assert.equal(after.prepare("SELECT count(*) AS count FROM formal_content_issue_reports").get()?.count, 0);
  assert.equal(after.prepare("SELECT note FROM content_issue_reports").get()?.note, "原有反馈");
  assert.equal(after.prepare("SELECT context_json FROM content_issue_reports").get()?.context_json, null);
  assert.equal(after.prepare("PRAGMA quick_check").get()?.quick_check, "ok");
  assert.equal(after.prepare("PRAGMA foreign_key_check").get(), undefined);
});
