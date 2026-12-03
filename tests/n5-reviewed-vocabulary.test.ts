import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadContent } from "../src/content/load.ts";
import { writeN5AudioPackage } from "../src/content/n5-audio-package.ts";
import { mergeReviewedN5Example } from "../src/content/n5-reviewed-examples.ts";
import { bindMountedN5Vocabulary } from "../src/content/n5-reviewed-vocabulary.ts";

test("已审词汇沿用稳定义项、复用精确独立录音，并合并共用例句", (context) => {
  const root = mkdtempSync(join(tmpdir(), "curve-n5-reviewed-words-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const directory = join(root, "package");
  const audioRoot = join(root, "source");
  mkdirSync(audioRoot);
  const example = {
    id: "s.n5.full.w.fixture", text: "コップに水を入れます。",
    reading: "こっぷにみずをいれます。", zh: "往杯子里倒水。",
  };
  const wordAudio = { id: "w.n5.full.fixture", text: "水", reading: "みず。" };
  const wrongReading = { id: "w.n5.full.other", text: "コップ", reading: "こぷ。" };
  const newVocabularyAudio = { id: "w.n5.full.new", text: "贈答", reading: "ぞうとう。" };
  const words = [
    { id: "w.水.1", form: "水", reading: "みず", meaning: "水", pos: "名词", usage: "水を入れる",
      notes: "饮用的水", answers: ["水", "みず"], variants: [{ reading: "みづ" }], examples: [example] },
    { id: "w.カップ.1", form: "カップ", reading: "かっぷ", meaning: "杯子", pos: "名词", usage: "カップに入れる",
      answers: ["カップ", "かっぷ"], examples: [example] },
    { id: "w.コップ.1", form: "コップ", reading: "こっぷ", meaning: "杯子", pos: "名词", usage: "コップに入れる",
      answers: ["コップ", "こっぷ"], examples: [example] },
    { id: "w.贈答.1", form: "贈答", reading: "ぞうとう", meaning: "送礼", pos: "名词", usage: "贈答用",
      answers: ["贈答", "ぞうとう"], examples: [example] },
  ];
  const standalone = new Map([["w.水.1", wordAudio], ["w.コップ.1", wrongReading], ["w.贈答.1", newVocabularyAudio]]);
  const records = [example, ...standalone.values()].map(({ id, text, reading }, index) => {
    const relativePath = `${index}.mp3`;
    writeFileSync(join(audioRoot, relativePath), id);
    return { id, number: String(index + 1), source: text, reading, voice: "fixture", note: "", relativePath,
      sha256: createHash("sha256").update(id).digest("hex") };
  });
  const rows = words.map((content) => {
    const clip = standalone.get(content.id);
    return { kind: "vocabulary" as const, id: content.id, source: "review.md", reviewVersion: "reviewed", note: "",
      content, audio: clip ? [example, clip] : [example] };
  });
  writeN5AudioPackage({ directory, audioRoot, recordings: records, rows });

  const base = loadContent();
  const before = base.knowledgePoints.find(({ id }) => id === "w.水.1");
  assert.ok(before?.type === "word");
  const audio = base.vocabularyAudio.find(({ items }) => items.includes(before.id));
  assert.ok(audio);
  const legacy = "audio/n5/w-legacy-fixture.mp3";
  const catalog = { ...base, vocabularyAudio: base.vocabularyAudio
    .filter(({ form }) => !["カップ", "コップ"].includes(form))
    .concat({ form: "カップ", reading: "カップ", items: [], audio: legacy }) };
  const result = bindMountedN5Vocabulary(catalog, directory);
  assert.equal(result.knowledgePoints.length, base.knowledgePoints.length + 3);
  const water = result.knowledgePoints.find(({ id }) => id === before.id);
  assert.deepEqual(water, { ...before, alternate_readings: ["みづ"], usage: [...new Set([...before.usage, "名词"])] });
  const cup = result.explanations.find(({ id }) => id === "exp.w.コップ.1");
  assert.deepEqual(cup?.examples, [example.id]);
  const merged = result.materials.filter(({ id }) => id === example.id);
  assert.equal(merged.length, 1);
  assert.deepEqual([...merged[0].items].sort(), words.map(({ id }) => id).sort());
  assert.equal(merged[0].audio, `audio/n5review/${records[0].sha256}.mp3`);
  assert.equal(result.vocabularyAudio.find(({ items }) => items.includes(before.id))?.audio, audio.audio);
  assert.deepEqual(result.vocabularyAudio.find(({ items }) => items.includes("w.カップ.1")), {
    form: "カップ", reading: "かっぷ", items: ["w.カップ.1"], audio: legacy,
  });
  const mountedAudioDigest = records.find(({ id }) => id === newVocabularyAudio.id)?.sha256;
  assert.equal(result.vocabularyAudio.find(({ items }) => items.includes("w.贈答.1"))?.audio,
    `audio/n5review/${mountedAudioDigest}.mp3`);
  assert.equal(result.vocabularyAudio.some(({ items }) => items.includes("w.コップ.1")), false);
  assert.equal(catalog.materials.some(({ id }) => id === example.id), false);
});

test("文字通过允许复用旧例句，原来未开放的录音继续等待录音复核", () => {
  const example = { id: "example", text: "水です。", reading: "みずです。", zh: "是水。" };
  const bundledAudio = "audio/n5/example.mp3";
  const material = { ...example, items: ["word"], kind: "sentence" as const, source: "curated" as const,
    domain: "日常", audio: bundledAudio };
  const draft = new Map([[example.id, { ...material, review: { status: "draft" as const, reviewers: [] } }]]);
  const approved = new Map([[example.id, { ...material, review: { status: "approved" as const, reviewers: ["已有复核"] } }]]);
  const text = mergeReviewedN5Example(draft, example, "word");
  assert.equal(text.review.status, "approved");
  assert.equal(text.audio, undefined);
  assert.equal(mergeReviewedN5Example(approved, example, "word").audio, bundledAudio);
  assert.throws(() => mergeReviewedN5Example(approved, { ...example, reading: "みずでした。" }, "word"), /稳定编号/);
});

test("原试听定稿仅在稳定编号、正文、假名和录音地址均匹配时重新开放", () => {
  const sample = loadContent().materials.find(({ id }) => id === "s.n5.g.001");
  assert.ok(sample?.audio);
  assert.equal(sample.review.status, "draft");
  assert.equal(mergeReviewedN5Example(new Map([[sample.id, sample]]), sample, sample.items[0]).audio, sample.audio);
  const changed = { ...sample, reading: "わたしはあさ、みずをのみません。" };
  assert.equal(mergeReviewedN5Example(new Map([[sample.id, changed]]), changed, changed.items[0]).audio, undefined);
  const changedPath = { ...sample, audio: "audio/n5/s.n5.g.002.mp3" };
  assert.equal(mergeReviewedN5Example(new Map([[sample.id, changedPath]]), changedPath, changedPath.items[0]).audio, undefined);
});
