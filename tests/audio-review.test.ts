import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
  const clip = new URL("../content/audio/kana/cosyvoice-u3042.mp3", import.meta.url);
  for (const file of [first, second, contrast, grandfather, duplicate, homophone, alternate, bread, breadKatakana]) {
    copyFileSync(clip, join(root, "content", file));
  }
  copyFileSync(clip, join(output, "revisions", "gi-r2.mp3"));
  const content = {
    "kana.json": [
      { id: "k.ぎ", form: "ぎ", reading: "gi", audio: first },
      { id: "k.ギ", form: "ギ", reading: "gi", audio: first },
    ],
    "kana-discrimination.json": [
      { id: "voicing", options: [{ text: "ぎ", kana: "ぎ", audio: first }] },
      { id: "contrast", options: [{ text: "鳥", kana: "とり", audio: contrast }] },
      { id: "length", options: [{ text: "おじいさん", kana: "おじいさん", vocabularyForm: "お祖父さん", audio: grandfather }] },
    ],
    "audio/n5/vocabulary.json": [
      { form: "鳥", reading: "とり", audio: duplicate, items: [] },
      { form: "取り", reading: "とり", audio: homophone, items: [] },
      { form: "お祖父さん", reading: "おじいさん", audio: alternate, items: [] },
      { form: "パン", reading: "ぱん", audio: bread, items: [] },
      { form: "パン", reading: "パン", audio: breadKatakana, items: [] },
      { form: "いくら", reading: "いくら", audio: second, items: [] },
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
  assert.deepEqual(initial.map(({ number }: { number: number }) => number), [1, 2, 3, 5, 7, 9]);
  assert.deepEqual(initial[1].sharedWith, [{ number: 4, id: "w-02", group: "vocabulary", text: "鳥", aliases: [] }]);
  assert.equal(initial[1].audio, contrast);
  assert.equal(initial[2].sharedWith[0].text, "お祖父さん");
  assert.equal(initial[3].text, "取り");
  assert.equal(initial[4].sharedWith[0].number, 8);
  writeFileSync(join(output, "revisions.json"), JSON.stringify({ "k.ぎ": "gi-r2.mp3", "w-04": "gi-r2.mp3" }));
  const withRevision = run();
  assert.equal(withRevision.status, 0, withRevision.stderr);

  assert.deepEqual(initial[0].aliases, ["k.ギ", "voicing:1"]);
  assert.deepEqual(manifest(), initial.map((entry: { number: number }) => [1, 3].includes(entry.number)
    ? { ...entry, revision: "revisions/gi-r2.mp3" }
    : entry));
  assert.match(readFileSync(join(output, "index.html"), "utf8"), /修订待复听/);

  writeFileSync(join(output, "revisions.json"), JSON.stringify({ "k.ぎ": "../gi-r2.mp3" }));
  assert.notEqual(run().status, 0);
  writeFileSync(join(output, "revisions.json"), JSON.stringify({ "k.ぐ": "gi-r2.mp3" }));
  assert.notEqual(run().status, 0);
});
