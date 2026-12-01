import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { loadContent } from "../src/content/load.ts";

const contentRoot = new URL("../content/", import.meta.url);

function checkMp3(audio: string) {
  const file = readFileSync(new URL(audio, contentRoot));
  assert.ok(file.length > 1_000, audio);
  assert.ok(file.subarray(0, 3).toString() === "ID3" || (file[0] === 0xff && (file[1] & 0xe0) === 0xe0), audio);
}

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
  const revisions = new Map([["え", "-r2"], ["お", "-r2"], ["へ", "-r3"]]);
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
    ["u3078-r3", ["u3078", "u3078-r2"]],
  ] as const) {
    const current = readFileSync(new URL(`audio/kana/cosyvoice-${file}.mp3`, contentRoot));
    for (const alias of aliases) {
      assert.deepEqual(readFileSync(new URL(`audio/kana/cosyvoice-${alias}.mp3`, contentRoot)), current);
    }
  }
});
