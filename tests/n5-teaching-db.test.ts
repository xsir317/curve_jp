import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { loadContent } from "../src/content/load.ts";
import { readN5TeachingSnapshot, writeN5TeachingSnapshot } from "../src/content/n5-teaching-db.ts";

const version = { text: "a".repeat(64), audio: "b".repeat(64) };

test("正式教学目录以独立记录落库，保留顺序并绑定同一文字和录音批次", (context) => {
  const database = new DatabaseSync(":memory:");
  context.after(() => database.close());
  const catalog = loadContent();
  assert.equal(readN5TeachingSnapshot(database, version), null);
  writeN5TeachingSnapshot(database, version, catalog);
  assert.deepEqual(readN5TeachingSnapshot(database, version), catalog);
  assert.equal(database.prepare(`
    SELECT id FROM n5_teaching_catalog WHERE collection = 'knowledgePoints' AND id = 'w.水.1'
  `).get()?.id, "w.水.1");
  assert.throws(() => readN5TeachingSnapshot(database, { ...version, audio: "c".repeat(64) }), /批次不匹配/u);
  assert.throws(() => writeN5TeachingSnapshot(database, version, catalog));
  assert.deepEqual(readN5TeachingSnapshot(database, version), catalog);
});

test("正式目录缺少已登记的记录时拒绝加载", (context) => {
  const database = new DatabaseSync(":memory:");
  context.after(() => database.close());
  writeN5TeachingSnapshot(database, version, loadContent());
  database.prepare("DELETE FROM n5_teaching_catalog WHERE collection = 'starterLessons' AND id = 'starter.02'").run();
  assert.throws(() => readN5TeachingSnapshot(database, version), /目录记录不完整/u);
});
