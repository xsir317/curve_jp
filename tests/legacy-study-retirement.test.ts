import assert from "node:assert/strict";
import { test } from "node:test";
import { openDatabase } from "../src/server/database.ts";

const retired = ["learner_event_log", "n5_study_sessions", "n4_study_sessions", "n3_study_sessions",
  "n4_study_exposures", "n4_study_lessons", "n3_study_exposures", "n3_study_lessons"];

test("v16 归档旧表，停止同步触发器并保持共用表可用", () => {
  using db = openDatabase(":memory:");
  assert.equal(db.prepare("PRAGMA user_version").get()?.user_version, 20);
  const tables = new Set(db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all().map(({ name }) => name));
  for (const name of retired) {
    assert.equal(tables.has(name), false, `${name} 仍可供不兼容镜像写入`);
    assert.ok(tables.has(`retired_${name}`), `缺少 ${name} 的留档`);
  }
  assert.ok(tables.has("formal_study_sessions"));
  assert.ok(tables.has("learner_event_log_v2"));
  assert.deepEqual(db.prepare(`SELECT name FROM sqlite_schema WHERE type = 'trigger'
    AND (name = 'mirror_legacy_learner_event' OR name GLOB 'n[3-5]_study_*_sync_*')`).all(), []);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
});
