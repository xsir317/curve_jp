import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { checkContentReferences, loadContent } from "../src/content/load.ts";

test("N5 参考句型覆盖现有语法样例，保留待展开的句型", () => {
  const { grammarSkeleton } = loadContent();
  assert.ok(grammarSkeleton.length >= 81);
  assert.ok(grammarSkeleton.every(({ levels }) => levels.includes("N5")));
  const sampleIds = new Set(grammarSkeleton.flatMap(({ sample_ids }) => sample_ids));
  assert.ok(sampleIds.size >= 20);
  assert.ok(sampleIds.has("g.に.相手"));
  assert.ok(grammarSkeleton.some(({ sample_ids }) => sample_ids.length === 0));
});

test("参考句型不能把非语法知识点列为语法样例", () => {
  const catalog = loadContent();
  const [reference, ...remaining] = catalog.grammarSkeleton;
  assert.throws(() => checkContentReferences({
    ...catalog,
    grammarSkeleton: [{ ...reference, sample_ids: ["w.水.1"] }, ...remaining],
  }), /找不到语法知识点 w\.水\.1/);
});

test("辨音题覆盖三类，每组可以以任一选项为播放目标", () => {
  const { kanaDiscrimination } = loadContent();
  assert.ok(kanaDiscrimination.length >= 15);
  for (const contrast of ["voicing", "vowel_length", "gemination"]) {
    assert.ok(kanaDiscrimination.filter((pair) => pair.contrast === contrast).length >= 5);
  }
  for (const { options } of kanaDiscrimination) {
    assert.equal(options.length, 2);
    assert.notEqual(options[0].kana, options[1].kana);
  }
});

test("71 项平假名和每组辨音的两侧配有可读取的 MP3", () => {
  const { knowledgePoints, kanaDiscrimination } = loadContent();
  const hiragana = knowledgePoints.filter((item) => item.type === "kana")
    .filter(({ form }) => /^[ぁ-ゖ]$/u.test(form));
  assert.equal(hiragana.length, 71);
  const audioRecords = [...hiragana, ...kanaDiscrimination.flatMap(({ options }) => options)];

  for (const { audio } of audioRecords) {
    assert.ok(audio?.match(/^audio\/kana\/[a-z0-9._-]+\.mp3$/));
    const file = readFileSync(new URL(`../content/${audio}`, import.meta.url));
    assert.ok(file.length > 1_000, audio);
    const startsWithFrame = file[0] === 0xff && (file[1] & 0xe0) === 0xe0;
    assert.ok(startsWithFrame || file.subarray(0, 3).toString() === "ID3", audio);
  }
});
