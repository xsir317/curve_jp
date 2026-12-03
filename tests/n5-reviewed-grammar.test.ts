import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkContentReferences, loadContent } from "../src/content/load.ts";
import { writeN5AudioPackage } from "../src/content/n5-audio-package.ts";
import { bindMountedReviewedGrammar, readMountedN5GrammarRecords, readMountedN5KanjiRecords } from "../src/content/n5-reviewed-grammar.ts";

test("已审语法与汉字读音按原编号入目录，保持旧讲解、词义及音频版本关系", (context) => {
  const root = mkdtempSync(join(tmpdir(), "curve-n5-grammar-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const baseline = loadContent();
  const note = baseline.explanations.find(({ id }) => id === "exp.g.は.主題")!;
  const previous = baseline.materials.find(({ id }) => id === "s.n5.g.001")!;
  const currentWord = baseline.knowledgePoints.find(({ id }) => id === "w.今日.1")!;
  assert.equal(currentWord.type, "word");
  const grammarId = "g.n5.shika-nai";
  const example = { id: "s.n5.g.full.shika-nai", text: "百円しかありません。",
    reading: "ひゃくえんしかありません。", zh: "只有一百日元。" };
  const formation = "名词或数量＋しか＋否定谓语。";
  const exercise = { kind: "fill", prompt: "机の上に本が二冊（　）ありません。", answers: ["しか"] };
  const kanjiId = "kr.今日.きょう";
  const kanji = { id: kanjiId, form: "今日", reading: "きょう", kind: "whole-word",
    examples: [{ form: "今日", reading: "きょう", wordId: currentWord.id }], note: "沿用完整词条的练习。" };
  const bytes = Buffer.from("approved fixture");
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  writeFileSync(join(root, "1.mp3"), bytes);
  const reviewed = { source: "review.md", reviewVersion: "1234567890abcdef", note: "" };
  const directory = join(root, "package");
  writeN5AudioPackage({ directory, audioRoot: root, rows: [
    { ...reviewed, kind: "grammar", id: "g.は.主題", audio: [],
      content: { item: { id: "g.は.主題", referenceIds: ["wa"], pattern: "[话题] + は + [关于话题的陈述]",
        track: "produce", reuse: { exampleIds: [previous.id], explanationId: note.id },
        exercise: { kind: "fill", prompt: "明日（　）何をしますか。", answers: ["は"] } }, note, examples: [previous] } },
    { ...reviewed, kind: "grammar", id: grammarId, audio: [example],
      content: { item: { id: grammarId, referenceIds: ["shika-nai"], pattern: "〜しか〜ない",
        track: "produce", formation, usage: "限定范围。", contrasts: ["「しか」搭配否定谓语。"], example, exercise },
      examples: [example] } },
    { ...reviewed, kind: "kanji", id: kanjiId, audio: [], content: kanji },
  ], recordings: [{ id: example.id, number: "1", source: example.text, reading: example.reading, sha256,
    relativePath: "1.mp3", voice: "fixture", note: "" }] });

  const catalog = bindMountedReviewedGrammar(baseline, directory);
  checkContentReferences(catalog);
  assert.deepEqual(catalog.explanations.find(({ id }) => id === note.id), note);
  const approvedText = catalog.materials.find(({ id }) => id === previous.id);
  assert.equal(approvedText?.review.status, "approved");
  assert.ok(previous.audio);
  assert.equal(approvedText?.audio, previous.audio);
  assert.deepEqual(catalog.grammarSkeleton.find(({ id }) => id === "shika-nai")?.sample_ids, [grammarId]);
  assert.deepEqual(catalog.grammarSkeleton.find(({ id }) => id === "wa")?.sample_ids, ["g.は.主題"]);
  const material = catalog.materials.find(({ id }) => id === example.id)!;
  assert.equal(material.audio, "audio/n5review/" + sha256 + ".mp3");
  assert.deepEqual(material.items, [grammarId]);
  const explanation = catalog.explanations.find(({ id }) => id === "exp." + grammarId)!;
  assert.ok(explanation.body.includes(formation));
  assert.deepEqual(explanation.examples, [example.id]);
  const reading = catalog.knowledgePoints.find(({ id }) => id === kanjiId);
  assert.equal(reading?.type, "kanji_reading");
  assert.ok(catalog.explanations.find(({ id }) => id === reading.explanation_id)?.body.includes("今日（きょう）"));
  assert.deepEqual(catalog.knowledgePoints.find(({ id }) => id === currentWord.id)?.relations.composed_of, [kanjiId]);
  assert.deepEqual(readMountedN5GrammarRecords(directory).find(({ id }) => id === grammarId)?.content.item.exercise, exercise);
  assert.deepEqual(readMountedN5KanjiRecords(directory)[0]?.content, kanji);
  const changedRecording = { ...baseline, materials: baseline.materials.map((material) =>
    material.id === previous.id ? { ...material, audio: "audio/n5/s.n5.g.002.mp3" } : material) };
  assert.equal(bindMountedReviewedGrammar(changedRecording, directory).materials.find(({ id }) => id === previous.id)?.audio, undefined);
  const incompatible = { ...baseline, knowledgePoints: baseline.knowledgePoints.map((item) =>
    item.type === "word" && item.id === currentWord.id ? { ...item, reading: "こんにち" } : item) };
  assert.throws(() => bindMountedReviewedGrammar(incompatible, directory), /汉字读音与已审例词不符/u);
});
