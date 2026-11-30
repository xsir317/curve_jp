import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("试听修订保留编号和辨音复用，只在本地替换有候选的播放项", (t) => {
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
  const clip = new URL("../content/audio/kana/cosyvoice-u3042.mp3", import.meta.url);
  for (const file of [first, second]) copyFileSync(clip, join(root, "content", file));
  copyFileSync(clip, join(output, "revisions", "gi-r2.mp3"));
  const content = {
    "kana.json": [
      { id: "k.ぎ", form: "ぎ", reading: "gi", audio: first },
      { id: "k.ギ", form: "ギ", reading: "gi", audio: first },
    ],
    "kana-discrimination.json": [{ id: "contrast", options: [{ text: "ぎ", kana: "ぎ", audio: first }] }],
    "audio/n5/vocabulary.json": [{ form: "いくら", reading: "いくら", audio: second, items: [] }],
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
  const [kana, vocabulary] = manifest();
  writeFileSync(join(output, "revisions.json"), JSON.stringify({ "k.ぎ": "gi-r2.mp3" }));
  const withRevision = run();
  assert.equal(withRevision.status, 0, withRevision.stderr);

  assert.equal(kana.number, 1);
  assert.deepEqual(kana.aliases, ["k.ギ", "contrast:1"]);
  assert.equal(vocabulary.number, 2);
  assert.deepEqual(manifest(), [{ ...kana, revision: "revisions/gi-r2.mp3" }, vocabulary]);
  assert.match(readFileSync(join(output, "index.html"), "utf8"), /修订待复听/);

  writeFileSync(join(output, "revisions.json"), JSON.stringify({ "k.ぎ": "../gi-r2.mp3" }));
  assert.notEqual(run().status, 0);
  writeFileSync(join(output, "revisions.json"), JSON.stringify({ "k.ぐ": "gi-r2.mp3" }));
  assert.notEqual(run().status, 0);
});
