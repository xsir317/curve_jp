import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { loadContent } from "../src/content/load.ts";
import { buildN5FixedListeningSupplement, readN5FixedListeningMappings } from "../src/content/n5-fixed-listening-supplement.ts";
import { importReviewedContentBatch } from "../src/content/reviewed-content-db.ts";

test("听力增补独立保存温度词条、句型、通过的映射和复核版本", (context) => {
  const db = new DatabaseSync(":memory:");
  context.after(() => db.close());
  const base = loadContent();
  const source = "b".repeat(64);
  const id = "s.n5.full.m.002";
  const passageVersion = "a".repeat(64);
  const approved = {
    words: [{ id: "w.温かい.1", form: "温かい", reading: "あたたかい", sense: "温热的（食物、饮品）",
      body: "温かいお茶。", accepted: ["温かい", "あたたかい"] },
    { id: "w.分.1", form: "分", reading: "ふん", sense: "分钟", body: "部分数字后读「ぷん」。", accepted: ["分", "ふん", "ぷん"] }],
    grammar: [], wordUpdates: [],
    grammarUpdates: [{ id: "g.から.起点", pattern: "[起点]＋から", meaning: "标记起点或来源", body: "也可标消息的来源。" }],
  };
  const sources = new Map([[id, { version: passageVersion }]]);
  const mappings = [{ id, words: ["w.温かい.1"], grammar: ["g.から.起点"], pendingMappings: [] }];
  assert.equal(readN5FixedListeningMappings(db, source, sources), undefined);
  const { batch, catalog } = buildN5FixedListeningSupplement(base, source, sources, approved, mappings);
  assert.ok(!base.knowledgePoints.some(({ id }) => id === "w.温かい.1"));
  const word = catalog.knowledgePoints.find(({ id }) => id === "w.温かい.1");
  assert.ok(word?.type === "word");
  assert.equal(word.reading, "あたたかい");
  const minutes = catalog.knowledgePoints.find(({ id }) => id === "w.分.1");
  assert.ok(minutes?.type === "word");
  assert.deepEqual(minutes.alternate_readings, ["ぷん"]);
  const grammar = catalog.knowledgePoints.find(({ id }) => id === "g.から.起点");
  assert.ok(grammar?.type === "grammar");
  assert.equal(grammar.pattern, "[起点]＋から");
  assert.equal(importReviewedContentBatch(db, batch), 4);
  assert.equal(importReviewedContentBatch(db, batch), 0);
  assert.deepEqual(readN5FixedListeningMappings(db, source, sources), mappings);
  assert.throws(() => readN5FixedListeningMappings(db, source, new Map([[id, { version: "c".repeat(64) }]])), /已审正文不匹配/u);
});
