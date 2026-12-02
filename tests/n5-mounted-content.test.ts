import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadContent } from "../src/content/load.ts";
import { writeN5AudioPackage } from "../src/content/n5-audio-package.ts";
import { bindMountedStarterContent, contentAudioFile } from "../src/content/n5-mounted-content.ts";

test("续编课从挂载的已审 SQLite 绑定录音，并保留现有课程的媒体地址", (context) => {
  const root = mkdtempSync(join(tmpdir(), "curve-mounted-n5-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const audioRoot = join(root, "review");
  mkdirSync(audioRoot);
  const directory = join(root, "package");
  const source = Buffer.from("approved fixture audio");
  const sha256 = createHash("sha256").update(source).digest("hex");
  const audio = { id: "s.n5.m2.04.a", text: "水です。", reading: "みずです。" };
  writeFileSync(join(audioRoot, "001.mp3"), source);
  writeN5AudioPackage({ directory, audioRoot, rows: [{ kind: "starter", id: "starter.04",
    source: "review.md", reviewVersion: "reviewed-text", note: "", content: { dialogue: [audio] }, audio: [audio] }],
  recordings: [{ id: audio.id, number: "001", source: audio.text, reading: audio.reading, sha256,
    relativePath: "001.mp3", voice: "voice", note: "" }] });

  const base = loadContent();
  const continued = { knowledgePoints: [], starterLessons: [], materials: [{ ...audio, audioMaterialId: audio.id,
    kind: "sentence", zh: "是水。", domain: "日常", items: ["w.水.1"], source: "curated",
    review: { status: "approved", reviewers: ["fixture"] } }] };
  const loaded = bindMountedStarterContent(base, continued, directory);
  assert.deepEqual(loaded.materials.slice(0, base.materials.length), base.materials);
  const path = `audio/n5review/${sha256}.mp3`;
  assert.equal(loaded.materials.at(-1)?.audio, path);
  assert.equal(contentAudioFile(path, directory), join(directory, "audio", `${sha256}.mp3`));
  assert.equal(contentAudioFile(`audio/n5review/${"0".repeat(64)}.mp3`, directory), null);
  assert.match(contentAudioFile("audio/n5/s.starter.01.a.mp3", directory)!, /content[\\/]audio[\\/]n5/u);
  assert.throws(() => bindMountedStarterContent(base, { ...continued,
    materials: continued.materials.map((material) => ({ ...material, reading: "みずでした。" })),
  }, directory), /录音和课文不匹配/u);
});
