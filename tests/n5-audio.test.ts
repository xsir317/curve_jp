import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { loadContent } from "../src/content/load.ts";
import { legacyKanaAudioPath } from "../src/content/release-scope.ts";

const contentRoot = new URL("../content/", import.meta.url);

function checkMp3(audio: string) {
  const file = readFileSync(new URL(audio, contentRoot));
  assert.ok(file.length > 1_000, audio);
  assert.ok(file.subarray(0, 3).toString() === "ID3" || (file[0] === 0xff && (file[1] & 0xe0) === 0xe0), audio);
}

function audioDigest(audio: string) {
  return createHash("sha256").update(readFileSync(new URL(audio, contentRoot))).digest("hex");
}

test("全部 91 个首发单音与辨音地址播放同一份试听定稿", () => {
  const { knowledgePoints, kanaDiscrimination } = loadContent();
  const recordings = new Set([
    ...knowledgePoints.filter((item) => item.type === "kana").map(({ audio }) => audio),
    ...kanaDiscrimination.flatMap(({ options }) => options.map(({ audio }) => audio)),
  ]);
  assert.equal(recordings.size, 91);
  for (const audio of recordings) {
    assert.ok(audio);
    const legacy = legacyKanaAudioPath(audio);
    assert.notEqual(legacy, audio);
    assert.equal(audioDigest(legacy), audioDigest(audio), legacy);
  }
});

test("共用试听卡的词汇兼容地址使用定稿录音", () => {
  for (const [approved, alias] of [
    ["kana/cosyvoice-kd.vowel_length.01.1.mp3", "w-671ed0a230db7c92"],
    ["kana/cosyvoice-kd.vowel_length.01.2.mp3", "w-9a9ea8e8d12d0d64"],
    ["kana/cosyvoice-kd.vowel_length.02.2.mp3", "w-44071d69e10cd261"],
    ["kana/cosyvoice-kd.vowel_length.03.1.mp3", "w-79db1765ce267dbf"],
    ["kana/cosyvoice-kd.vowel_length.04.1.mp3", "w-50a2492e692d1ba3"],
    ["kana/cosyvoice-kd.vowel_length.05.1.mp3", "w-683f3e7fb08574be"],
    ["kana/cosyvoice-kd.gemination.03.1.mp3", "w-317542d02c5ef8f1"],
    ["kana/cosyvoice-kd.gemination.04.2.mp3", "w-36897e1da4acc4a1"],
    ["n5/w-6a195ff6cdc9b37c.mp3", "w-3ad79496437df6db"],
  ] as const) {
    const digest = audioDigest(`audio/${approved}`);
    assert.equal(audioDigest(`audio/n5/${alias}.mp3`), digest, alias);
  }
});

test("N5 例句和起步期材料引用自带的 MP3", () => {
  const { materials } = loadContent();
  const voiced = materials.filter(({ audio }) => typeof audio === "string");
  assert.ok(voiced.length >= 91);
  for (const { id, audio } of voiced) {
    assert.equal(audio, `audio/n5/${id}.mp3`);
    checkMp3(audio);
  }
});

test("词汇音频按词形和读音索引，多义词保留各自的知识点引用", () => {
  const vocabulary = JSON.parse(readFileSync(new URL("audio/n5/vocabulary.json", contentRoot), "utf8")) as {
    form: string;
    reading: string;
    items: string[];
    audio: string;
  }[];
  assert.ok(vocabulary.length >= 678);
  const entries = new Set<string>();
  for (const { form, reading, audio } of vocabulary) {
    const identity = `${form}\0${reading}`;
    assert.ok(form && reading && !entries.has(identity), `${form} ${reading}`);
    assert.match(audio, /^audio\/n5\/w-[0-9a-f]{16}\.mp3$/);
    entries.add(identity);
    checkMp3(audio);
  }
  assert.deepEqual(vocabulary.find(({ form, reading }) => form === "聞く" && reading === "きく")?.items,
    ["w.聞く.1", "w.聞く.2"]);

  const aunt = vocabulary.find(({ form, reading }) => form === "伯母さん" && reading === "おばさん");
  const contrast = loadContent().kanaDiscrimination.find(({ id }) => id === "kd.vowel_length.01")
    ?.options.find(({ kana }) => kana === "おばさん");
  assert.ok(aunt?.audio && contrast?.audio);
  assert.ok(readFileSync(new URL(aunt.audio, contentRoot)).equals(readFileSync(new URL(contrast.audio, contentRoot))),
    "「伯母さん」应复用已确认的「おばさん」辨音录音");
});

test("平片假名共用单音，当前与已保存课次的试用地址播放修订版", () => {
  const revisions = new Map([
    ["え", "-r2"], ["お", "-r2"], ["ぎ", "-r2"], ["じ", "-r3"], ["ぢ", "-r3"], ["へ", "-r3"], ["ん", "-r6"],
  ]);
  const kana = loadContent().knowledgePoints.filter((item) => item.type === "kana");
  const hiragana = kana.filter(({ form }) => /^[ぁ-ゖ]$/u.test(form));
  for (const { form, audio } of hiragana) {
    const katakana = String.fromCharCode(form.charCodeAt(0) + 0x60);
    const codepoint = form.charCodeAt(0).toString(16);
    const version = revisions.get(form) ?? "";
    assert.equal(audio, `audio/kana/cosyvoice-u${codepoint}${version}.mp3`);
    assert.equal(kana.find((item) => item.form === katakana)?.audio, audio);
    checkMp3(audio);
    checkMp3(`audio/kana/u${codepoint}.mp3`);
  }
  for (const [file, aliases] of [
    ["u3048-r2", ["u3048"]],
    ["u304a-r2", ["u304a"]],
    ["u304e-r2", ["u304e"]],
    ["u3058-r3", ["u3058"]],
    ["u3062-r3", ["u3062"]],
    ["u3078-r3", ["u3078", "u3078-r2"]],
    ["u3093-r6", ["u3093"]],
  ] as const) {
    const current = readFileSync(new URL(`audio/kana/cosyvoice-${file}.mp3`, contentRoot));
    for (const alias of aliases) {
      assert.deepEqual(readFileSync(new URL(`audio/kana/cosyvoice-${alias}.mp3`, contentRoot)), current);
    }
  }
});

test("使用试听确认的单音、共用辨音和起步课录音", () => {
  const { kanaDiscrimination } = loadContent();
  assert.equal(
    kanaDiscrimination.find(({ id }) => id === "kd.voicing.02")?.options.find(({ kana }) => kana === "ぎ")?.audio,
    "audio/kana/cosyvoice-u304e-r2.mp3",
  );
  for (const [file, approved] of [
    ["audio/kana/cosyvoice-u3093-r6.mp3", "d2cfbeec534f2e152e350d2f484b2e8488615f6aae0c9a7b21e7df4e2b18db51"],
    ["audio/kana/cosyvoice-u304e-r2.mp3", "ffc102dd2e200d95e22d0cd1c2944573ee0b7eb1f0d20c00f54431aeb2802a92"],
    ["audio/kana/cosyvoice-u3058-r3.mp3", "30c91b0d60589b09fac06e4431e357630d68ef77922dd9921bad54bb5ada6421"],
    ["audio/kana/cosyvoice-u3062-r3.mp3", "30c91b0d60589b09fac06e4431e357630d68ef77922dd9921bad54bb5ada6421"],
    ["audio/kana/cosyvoice-kd.vowel_length.02.2.mp3", "f73822840848b6a2023a5d3d250ba0b7594074f8e6a230ff1e5cf8bf1759a5b4"],
    ["audio/n5/w-44071d69e10cd261.mp3", "f73822840848b6a2023a5d3d250ba0b7594074f8e6a230ff1e5cf8bf1759a5b4"],
    ["audio/n5/w-ca8d0efe19a338c6.mp3", "3f825e5efd0b92a7e3a7990927a18df15e4430aeb371065b90c845ab3fc86812"],
    ["audio/n5/s.n5.w.049.mp3", "6ccc31328e5daa3e989ff83771ac182340e49f5713c2ac2f03686c5187127a72"],
  ]) {
    const bytes = readFileSync(new URL(file, contentRoot));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), approved, file);
  }
});
