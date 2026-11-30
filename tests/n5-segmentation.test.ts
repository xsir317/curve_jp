import assert from "node:assert/strict";
import { test } from "node:test";
import { loadContent } from "../src/content/load.ts";
import { createN5Segmenter } from "../src/content/n5-segmentation.ts";

const segment = await createN5Segmenter(loadContent());

test("分词还原动词原形并区分助词、助动词和标点", () => {
  const tokens = segment("パンを食べます。");

  assert.deepEqual(tokens.map(({ surface, status }) => [surface, status]), [
    ["パン", "listed"], ["を", "function"], ["食べ", "listed"], ["ます", "function"], ["。", "punctuation"],
  ]);
  assert.equal(tokens[2].lemma, "食べる");
  assert.equal(tokens[2].position, 4);
  assert.deepEqual(tokens[2].candidateIds, ["w.食べる.1"]);
});

test("词表合并已建词汇和骨架，多义词保留所有候选", () => {
  const tokens = segment("日本語を聞く。鉛筆。");
  const language = tokens.find(({ surface }) => surface === "日本語");
  const hear = tokens.find(({ lemma }) => lemma === "聞く");
  const pencil = tokens.find(({ lemma }) => lemma === "鉛筆");

  assert.equal(language?.status, "listed");
  assert.deepEqual(language.candidateIds, ["w.日本語.1"]);
  assert.deepEqual(hear?.candidateIds, ["w.聞く.1", "w.聞く.2"]);
  assert.equal(pencil?.status, "listed");
  assert.deepEqual(pencil.candidateIds, []);
});

test("假名读法只提供候选，已知词表外词和分词未知项分别报告", () => {
  const reading = segment("わたし")[0];
  assert.equal(reading.status, "reading");
  assert.ok(reading.candidateIds.includes("w.私.1"));
  assert.ok(reading.candidateForms.includes("私"));

  const tokens = segment("検討 QZXV。");
  const outside = tokens.find(({ surface }) => surface === "検討");
  const unknown = tokens.find(({ surface }) => surface === "QZXV");
  assert.equal(outside?.status, "outside");
  assert.equal(outside.lemma, "検討");
  assert.deepEqual(outside.candidateIds, []);
  assert.equal(unknown?.status, "unknown");
  assert.equal(unknown.lemma, null);
  assert.equal(segment("椅子")[0].status, "outside");
});
