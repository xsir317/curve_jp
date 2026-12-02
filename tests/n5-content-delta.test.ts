import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { verifyN5AudioPackage, writeN5AudioPackage } from "../src/content/n5-audio-package.ts";
import { createN5ContentDelta, stageN5ContentDelta } from "../tools/n5-content-delta.ts";

function packages(context: { after: (callback: () => void) => void }) {
  const directory = mkdtempSync(join(tmpdir(), "curve-package-delta-"));
  const staged = join(directory, "staged");
  context.after(() => {
    if (process.platform !== "win32" && existsSync(staged)) {
      chmodSync(staged, 0o700);
      chmodSync(join(staged, "audio"), 0o700);
    }
    rmSync(directory, { recursive: true, force: true });
  });
  const audioRoot = join(directory, "review");
  mkdirSync(audioRoot);
  const assets = [
    { id: "s.water", text: "水です。", reading: "みずです。" },
    { id: "s.tea", text: "お茶です。", reading: "おちゃです。" },
  ];
  const rows = assets.map((asset) => ({ kind: "vocabulary", id: asset.id, source: "review.md", reviewVersion: "r1", note: "",
    content: { example: asset }, audio: [asset] }));
  function approved(bytes: string, revision: string, index: number) {
    const clip = assets[index];
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const relativePath = revision + ".mp3";
    writeFileSync(join(audioRoot, relativePath), bytes);
    return { id: clip.id, number: String(index + 1), source: clip.text, reading: clip.reading,
      relativePath, sha256, voice: "voice", note: "通过" };
  }
  const shared = approved("audited water sound", "shared", 0);
  const previous = approved("audited previous tea sound", "previous", 1);
  const replacement = approved("audited replacement tea sound", "replacement", 1);
  const baseline = join(directory, "baseline");
  const target = join(directory, "target");
  for (const [output, audio] of [[baseline, previous], [target, replacement]] as const) {
    writeN5AudioPackage({ directory: output, audioRoot, rows, recordings: [shared, audio] });
  }
  return { directory, baseline, target, shared, previous, replacement,
    delta: join(directory, "delta"), staged };
}

test("音频差量只交付替换录音，重建时复用未变文件并保留基线", (context) => {
  const { baseline, target, delta, staged, shared, previous, replacement } = packages(context);
  const created = createN5ContentDelta(baseline, target, delta);
  assert.deepEqual(readdirSync(join(delta, "audio")), [replacement.sha256 + ".mp3"]);
  assert.equal(created.transferred, 1);
  assert.equal(created.reused, 1);
  assert.equal(created.retired, 1);
  assert.deepEqual(stageN5ContentDelta(baseline, delta, staged), created);
  assert.deepEqual(verifyN5AudioPackage(staged), verifyN5AudioPackage(target));
  assert.deepEqual(readdirSync(join(staged, "audio")).sort(), [shared.sha256 + ".mp3", replacement.sha256 + ".mp3"].sort());
  assert.equal(readFileSync(join(baseline, "audio", previous.sha256 + ".mp3"), "utf8"), "audited previous tea sound");
  assert.throws(() => stageN5ContentDelta(baseline, delta, staged), /已存在/u);
  assert.throws(() => createN5ContentDelta(baseline, target, join(baseline, "bad")), /目标不可写入/u);
  if (process.platform !== "win32") {
    assert.equal(statSync(staged).mode & 0o222, 0);
    assert.equal(statSync(join(staged, "audio", shared.sha256 + ".mp3")).mode & 0o222, 0);
    assert.notEqual(statSync(join(baseline, "audio", shared.sha256 + ".mp3")).mode & 0o222, 0);
  }
});

test("相同版本无需传音频，输入错误时不发布不完整目录", (context) => {
  const { baseline, target, delta, staged, directory, replacement } = packages(context);
  assert.equal(createN5ContentDelta(baseline, baseline, delta).transferred, 0);
  assert.deepEqual(readdirSync(join(delta, "audio")), []);
  assert.throws(() => stageN5ContentDelta(target, delta, staged), /基线清单/u);
  assert.equal(existsSync(staged), false);
  stageN5ContentDelta(baseline, delta, staged);
  assert.deepEqual(verifyN5AudioPackage(staged), verifyN5AudioPackage(baseline));
  const badDelta = join(directory, "invalid-delta");
  const absent = join(directory, "absent");
  createN5ContentDelta(baseline, target, badDelta);
  const clip = join(badDelta, "audio", replacement.sha256 + ".mp3");
  writeFileSync(clip, "changed transfer");
  assert.throws(() => stageN5ContentDelta(baseline, badDelta, absent), /SHA-256/u);
  assert.equal(existsSync(absent), false);
  rmSync(clip);
  assert.throws(() => stageN5ContentDelta(baseline, badDelta, absent), /差量 MP3/u);
  assert.equal(existsSync(absent), false);
});
