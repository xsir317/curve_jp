import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadContent } from "../src/content/load.ts";
import { writeN5AudioPackage } from "../src/content/n5-audio-package.ts";
import { bindReviewedN5Reference, ReviewedN5ReferenceSchema } from "../src/content/n5-reviewed-reference.ts";

test("已审 N5 参考数据库保留原内容、复核版本以及私有听力和课次的录音引用", (context) => {
  const root = mkdtempSync(join(tmpdir(), "curve-n5-reference-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const audioRoot = join(root, "recordings");
  mkdirSync(audioRoot);
  const directory = join(root, "bundle");
  const quantity = { id: "s.n5.qd.003", text: "卵はいくつですか？", reading: "たまごはいくつですか？",
    spoken: "たまごわいくつですか？", zh: "鸡蛋要几个？" };
  const passage = { id: "s.n5.full.m.009", title: "教室标题", kind: "dialogue", text: "部屋に本があります。",
    reading: "へやにほんがあります。", zh: "房间里有书。", focus: ["位置"],
    checks: [{ prompt: "房间里有什么？", accepted: ["书"], options: ["书", "橡皮"] }],
    production: { prompt: "写出中译", accepted: ["房间里有书。"] } };
  const lesson = { id: "starter.04", title: "复习", track: "starter", targets: [{ form: "本", reading: "ほん" }],
    grammar: ["ni-location"], dialogue: [
      { ...passage, id: "s.n5.m2.04.a", speaker: "A" },
      { ...quantity, id: "s.n5.m2.04.b", ref: quantity.id, speaker: "B" },
    ].map(({ id, text, reading, zh, speaker, ...row }) =>
      ({ id, text, reading, zh, speaker, ...("ref" in row && { ref: row.ref }) })),
    dictation: "s.n5.m2.04.a", practice: { ...quantity, id: "s.n5.m2.04.practice", ref: quantity.id,
      prompt: "问鸡蛋要几个", accepted: [quantity.text, quantity.reading] } };
  const concept = { id: "c.助数词", title: "数量", kind: "pattern", body: "请先看例句。",
    covers: ["w.本.1"], trigger: { type: "after_examples", stage: "starter", min: 1 },
    examples: [{ ref: quantity.id }], checks: [{ prompt: "多少？", accepted: ["いくつ"] }], sources: ["https://example.test"] };
  const source = "review.md";
  const proof = { reviewVersion: "b".repeat(16), source, note: "通过" };
  const rows = [
    { ...proof, kind: "quantity", id: quantity.id, content: quantity, audio: [quantity] },
    { ...proof, kind: "material", id: passage.id, content: passage, audio: [passage] },
    { ...proof, kind: "concept", id: concept.id, content: concept, audio: [] },
    { ...proof, kind: "starter", id: lesson.id, content: lesson, audio: [lesson.dialogue[0], quantity] },
  ];
  const recordings = [quantity, passage, lesson.dialogue[0]].map(({ id, text, reading }, index) => {
    const relativePath = index + ".mp3";
    const bytes = "reviewed test bytes " + index;
    writeFileSync(join(audioRoot, relativePath), bytes);
    return { id, number: "00" + (index + 1), source: text, reading, relativePath,
      sha256: createHash("sha256").update(bytes).digest("hex"), voice: "fixture", note: "" };
  });
  writeN5AudioPackage({ directory, audioRoot, rows, recordings });
  const catalog = loadContent();
  const needed = [{ id: "w.卵.1", form: "卵", reading: "たまご" }, { id: "w.いくつ.1", form: "いくつ", reading: "いくつ" }];
  const word = catalog.knowledgePoints.find((row) => row.type === "word");
  assert.ok(word);
  for (const item of needed) {
    if (!catalog.knowledgePoints.some(({ id }) => id === item.id)) catalog.knowledgePoints.push({ ...word, ...item });
  }

  const resolved = bindReviewedN5Reference(catalog, directory);
  const reference = ReviewedN5ReferenceSchema.parse(resolved.n5Reference);
  assert.deepEqual(reference.concepts[0].content, concept);
  assert.deepEqual(reference.materials[0].content, passage);
  assert.deepEqual(reference.starter[0].content, lesson);
  assert.deepEqual(reference.quantities[0].content, quantity);
  assert.equal(reference.quantities[0].review.version, proof.reviewVersion);
  assert.equal(reference.quantities[0].recordings[0].asset.id, quantity.id);
  assert.deepEqual(new Set(reference.starter[0].recordings.map(({ asset }) => asset.id)), new Set([lesson.dialogue[0].id, quantity.id]));
  assert.equal(reference.materials[0].recordings[0].asset.id, passage.id);
  assert.equal(resolved.materials.some(({ id }) => id === passage.id), false);
  const example = resolved.materials.find(({ id }) => id === quantity.id);
  assert.equal(example?.audio, "audio/n5review/" + recordings[0].sha256 + ".mp3");
  assert.ok(example?.items.includes("w.卵.1"));
  assert.equal(catalog.materials.some(({ id }) => id === quantity.id), false);
});
