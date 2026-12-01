import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("试听清单合并同词的不同用途，保留原编号并支持通过任一素材 ID 修订", (t) => {
  const root = mkdtempSync(join(tmpdir(), "curve-audio-review-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const output = join(root, ".local", "audio-review");
  mkdirSync(join(output, "revisions"), { recursive: true });
  mkdirSync(join(root, "tools"));
  mkdirSync(join(root, "content", "audio", "kana"), { recursive: true });
  mkdirSync(join(root, "content", "audio", "n5"));
  copyFileSync(new URL("../tools/build-audio-review.mjs", import.meta.url), join(root, "tools", "build-audio-review.mjs"));

  const first = "audio/kana/gi.mp3";
  const second = "audio/n5/w-01.mp3";
  const contrast = "audio/kana/contrast.mp3";
  const grandfather = "audio/kana/ojii.mp3";
  const duplicate = "audio/n5/w-02.mp3";
  const homophone = "audio/n5/w-03.mp3";
  const alternate = "audio/n5/w-04.mp3";
  const bread = "audio/n5/w-05.mp3";
  const breadKatakana = "audio/n5/w-06.mp3";
  const seventhContrast = "audio/kana/seventh.mp3";
  const seventh = "audio/n5/w-07.mp3";
  const twentieth = "audio/n5/w-08.mp3";
  const zero = "audio/n5/w-09.mp3";
  const unrelated = "audio/n5/w-10.mp3";
  const clip = new URL("../content/audio/kana/cosyvoice-u3042.mp3", import.meta.url);
  const originalBytes = readFileSync(clip);
  const revisedBytes = Buffer.concat([originalBytes, Buffer.from([0])]);
  const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
  const originalVersion = hash(originalBytes);
  const revisedVersion = hash(revisedBytes);
  for (const file of [first, second, contrast, grandfather, duplicate, homophone, alternate, bread, breadKatakana,
    seventhContrast, seventh, twentieth, zero, unrelated]) {
    copyFileSync(clip, join(root, "content", file));
  }
  writeFileSync(join(output, "revisions", "gi-r2.mp3"), revisedBytes);
  const content = {
    "kana.json": [
      { id: "k.ぎ", form: "ぎ", reading: "gi", audio: first },
      { id: "k.ギ", form: "ギ", reading: "gi", audio: first },
    ],
    "kana-discrimination.json": [
      { id: "voicing", options: [{ text: "ぎ", kana: "ぎ", audio: first }] },
      { id: "contrast", options: [{ text: "鳥", kana: "とり", audio: contrast }] },
      { id: "length", options: [{ text: "おじいさん", kana: "おじいさん", vocabularyForm: "お祖父さん", audio: grandfather }] },
      { id: "date", options: [{ text: "七日", kana: "なのか", audio: seventhContrast }] },
    ],
    "audio/n5/vocabulary.json": [
      { form: "鳥", reading: "とり", audio: duplicate, items: [] },
      { form: "取り", reading: "とり", audio: homophone, items: [] },
      { form: "お祖父さん", reading: "おじいさん", audio: alternate, items: [] },
      { form: "パン", reading: "ぱん", audio: bread, items: [] },
      { form: "パン", reading: "パン", audio: breadKatakana, items: [] },
      { form: "いくら", reading: "いくら", audio: second, items: [] },
      { form: "七日", reading: "なのか", audio: seventh, items: [] },
      { form: "２０日", reading: "はつか", audio: twentieth, items: [] },
      { form: "ゼロ", reading: "ゼロ", audio: zero, items: [] },
      { form: "万年筆", reading: "まんねんひつ", audio: unrelated, items: [] },
    ],
    "starter-lessons.json": [],
    "starter-materials.json": [],
    "n5-grammar-materials.json": [],
    "n5-word-materials.json": [],
  };
  for (const [file, value] of Object.entries(content)) {
    writeFileSync(join(root, "content", file), JSON.stringify(value));
  }

  const run = () => spawnSync(process.execPath, ["tools/build-audio-review.mjs"], { cwd: root, encoding: "utf8" });
  const manifest = () => JSON.parse(readFileSync(join(output, "manifest.json"), "utf8")).entries;
  const original = run();
  assert.equal(original.status, 0, original.stderr);
  const initial = manifest();
  assert.ok(initial.every(({ audioVersion }: { audioVersion?: string }) => audioVersion === originalVersion));
  assert.deepEqual(initial.map(({ number }: { number: number }) => number), [1, 2, 3, 4, 6, 8, 10, 12, 13, 14]);
  assert.deepEqual(initial[1].sharedWith, [{ number: 5, id: "w-02", group: "vocabulary", text: "鳥", aliases: [] }]);
  assert.equal(initial[1].audio, contrast);
  assert.equal(initial[2].sharedWith[0].text, "お祖父さん");
  assert.equal(initial[4].text, "取り");
  assert.equal(initial[5].sharedWith[0].number, 9);
  assert.deepEqual(JSON.parse(readFileSync(join(output, "number-plan.json"), "utf8")), [
    { id: "w-07", form: "七日", reading: "なのか", text: "なのか。", audio: seventh },
    { id: "w-08", form: "２０日", reading: "はつか", text: "はつか。", audio: twentieth },
    { id: "w-09", form: "ゼロ", reading: "ゼロ", text: "ゼロ。", audio: zero },
  ]);
  const vocabularyPlan = JSON.parse(readFileSync(join(output, "vocabulary-plan.json"), "utf8"));
  assert.equal(vocabularyPlan.length, content["audio/n5/vocabulary.json"].length);
  assert.deepEqual(vocabularyPlan.find(({ audio }: { audio: string }) => audio === unrelated),
    { id: "w-10", form: "万年筆", reading: "まんねんひつ", text: "まんねんひつ。", audio: unrelated });
  assert.deepEqual(initial.filter(({ numberRelated }: { numberRelated?: boolean }) => numberRelated)
    .map(({ id }: { id: string }) => id), ["date:1", "w-08", "w-09"]);
  assert.equal("numberRelated" in initial[9], false);
  const approved = join(output, "approved.json");
  writeFileSync(approved, JSON.stringify({ "k.ぎ": originalVersion, "length:1": revisedVersion }));
  writeFileSync(join(output, "revisions.json"), JSON.stringify({ "k.ぎ": "gi-r2.mp3", "w-04": "gi-r2.mp3" }));
  const withRevision = run();
  assert.equal(withRevision.status, 0, withRevision.stderr);

  assert.deepEqual(initial[0].aliases, ["k.ギ", "voicing:1"]);
  const revised = manifest();
  assert.deepEqual(revised[0], { ...initial[0], revision: "revisions/gi-r2.mp3", audioVersion: revisedVersion,
    approvedVersion: originalVersion });
  assert.deepEqual(revised[2], { ...initial[2], revision: "revisions/gi-r2.mp3", audioVersion: revisedVersion,
    approvedVersion: revisedVersion });
  assert.deepEqual(revised.filter(({ number }: { number: number }) => number !== 1 && number !== 3),
    initial.filter(({ number }: { number: number }) => number !== 1 && number !== 3));
  const page = readFileSync(join(output, "index.html"), "utf8");
  assert.match(page, /修订待复听/);
  assert.match(page, /标记通过/);
  assert.match(page, /跳过已通过/);
  assert.match(page, /已听通过/);
  assert.match(page, /数字相关/);
  assert.match(page, /跳过数字/);

  writeFileSync(join(root, "content", first), revisedBytes);
  writeFileSync(join(output, "revisions.json"), JSON.stringify({ "w-04": "gi-r2.mp3" }));
  writeFileSync(approved, JSON.stringify({ "k.ぎ": revisedVersion, "length:1": revisedVersion }));
  const promoted = run();
  assert.equal(promoted.status, 0, promoted.stderr);
  assert.equal(manifest()[0].revision, undefined);
  assert.equal(manifest()[0].audioVersion, revisedVersion);
  assert.equal(manifest()[0].approvedVersion, revisedVersion);

  writeFileSync(join(root, "content", first), originalBytes);
  const overwritten = run();
  assert.equal(overwritten.status, 0, overwritten.stderr);
  assert.equal(manifest()[0].audioVersion, originalVersion);
  assert.equal(manifest()[0].approvedVersion, revisedVersion);

  const date = content["audio/n5/vocabulary.json"].find(({ audio }) => audio === seventh)!;
  date.reading = "七日";
  writeFileSync(join(root, "content", "audio/n5/vocabulary.json"), JSON.stringify(content["audio/n5/vocabulary.json"]));
  const invalidNumber = run();
  assert.notEqual(invalidNumber.status, 0);
  assert.match(invalidNumber.stderr, /w-07/);
  date.reading = "なのか";
  writeFileSync(join(root, "content", "audio/n5/vocabulary.json"), JSON.stringify(content["audio/n5/vocabulary.json"]));

  writeFileSync(join(output, "revisions.json"), JSON.stringify({ "k.ぎ": "../gi-r2.mp3" }));
  assert.notEqual(run().status, 0);
  writeFileSync(join(output, "revisions.json"), JSON.stringify({ "k.ぐ": "gi-r2.mp3" }));
  assert.notEqual(run().status, 0);
});

test("词汇合成计划可在没有录音时使用，并拒绝无效注音", (t) => {
  const root = mkdtempSync(join(tmpdir(), "curve-vocabulary-plan-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "tools"));
  mkdirSync(join(root, "content", "audio", "n5"), { recursive: true });
  copyFileSync(new URL("../tools/build-audio-review.mjs", import.meta.url), join(root, "tools", "build-audio-review.mjs"));

  const index = join(root, "content", "audio", "n5", "vocabulary.json");
  const rows = [
    { form: "昨夜", reading: "ゆうべ", audio: "audio/n5/w-01.mp3", items: [] },
    { form: "時々", reading: "ときどき", audio: "audio/n5/w-02.mp3", items: [] },
  ];
  const run = () => spawnSync(process.execPath, ["tools/build-audio-review.mjs", "--vocabulary-plan"], { cwd: root, encoding: "utf8" });
  writeFileSync(index, JSON.stringify(rows));
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), [
    { id: "w-01", form: "昨夜", reading: "ゆうべ", text: "ゆうべ。", audio: "audio/n5/w-01.mp3" },
    { id: "w-02", form: "時々", reading: "ときどき", text: "ときどき。", audio: "audio/n5/w-02.mp3" },
  ]);
  assert.equal(existsSync(join(root, ".local")), false);

  for (const reading of ["昨夜", "", undefined]) {
    writeFileSync(index, JSON.stringify([{ ...rows[0], reading }]));
    const invalid = run();
    assert.notEqual(invalid.status, 0);
    assert.match(invalid.stderr, /w-01/);
  }
});
