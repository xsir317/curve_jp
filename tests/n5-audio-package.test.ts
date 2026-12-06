import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { verifyN5AudioPackage, writeN5AudioPackage } from "../src/content/n5-audio-package.ts";
import { mountedN5Manifest } from "../src/content/n5-mounted-content.ts";

function fixture(context: { after: (callback: () => void) => void }) {
  const root = mkdtempSync(join(tmpdir(), "curve-n5-audio-package-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const audioRoot = join(root, "review");
  mkdirSync(audioRoot);
  const bytes = Buffer.from("reviewed audio fixture");
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const clip = { id: "s.n5.full.w.001", text: "水です。", reading: "みずです。" };
  const alias = { ...clip, id: "s.n5.g.full.water" };
  const rows = [clip, alias].map((audio, index) => ({ kind: index ? "grammar" : "vocabulary",
    id: index ? "g.です.名詞" : "w.水.1", source: "review.md", reviewVersion: "reviewed-text", note: "",
    content: { example: audio, meaning: "水" }, audio: [audio] }));
  const relativePath = "001.mp3";
  writeFileSync(join(audioRoot, relativePath), bytes);
  const recordings = [clip, alias].map(({ id, text: source, reading }, index) => ({
    id, source, reading, number: String(index + 1).padStart(3, "0"), sha256, relativePath, voice: "voice", note: "试听通过",
  }));
  return { directory: join(root, "package"), audioRoot, rows, recordings, sha256, bytes };
}

test("N5 内容包把同一录音的两个语料编号关联到同库的已审正文版本", (context) => {
  const input = fixture(context);
  const manifest = writeN5AudioPackage(input);
  assert.deepEqual(verifyN5AudioPackage(input.directory), manifest);
  assert.equal(manifest.textBatch.records, 2);
  assert.equal(manifest.audioBatch.records, 2);
  assert.equal(manifest.recordings, 1);
  const audio = `audio/${input.sha256}.mp3`;
  assert.deepEqual(readFileSync(join(input.directory, audio)), input.bytes);
  const db = new DatabaseSync(join(input.directory, manifest.database.file), { readOnly: true });
  try {
    const row = db.prepare("SELECT payload FROM reviewed_content_records WHERE kind = 'audio' AND id = ?")
      .get(input.recordings[0].id);
    const { recording, targets } = JSON.parse(String(row?.payload));
    assert.deepEqual(recording, { path: audio, sha256: input.sha256, voice: "voice" });
    const target = db.prepare("SELECT version FROM reviewed_content_records WHERE kind = 'vocabulary' AND id = 'w.水.1'").get();
    assert.deepEqual(targets, [{ kind: "vocabulary", id: "w.水.1", version: target?.version }]);
  } finally {
    db.close();
  }
  assert.throws(() => writeN5AudioPackage(input), /已存在/u);
});

test("拒绝注音已变化的录音，且文件指纹不符时整包校验失败", (context) => {
  const input = fixture(context);
  assert.throws(() => writeN5AudioPackage({ ...input,
    recordings: [{ ...input.recordings[0], reading: "みずでした。" }],
  }), /正文或注音不匹配/u);
  assert.equal(existsSync(input.directory), false);

  writeN5AudioPackage(input);
  writeFileSync(join(input.directory, "audio", `${input.sha256}.mp3`), "changed audio");
  assert.throws(() => verifyN5AudioPackage(input.directory), /不符合 SHA-256/u);
});

test("重算数据库摘要后仍能发现正文记录偏离已审指纹", (context) => {
  const input = fixture(context);
  const manifest = writeN5AudioPackage(input);
  const path = join(input.directory, manifest.database.file);
  const database = new DatabaseSync(path);
  try {
    database.prepare(`
      UPDATE reviewed_content_records SET payload = json_set(payload, '$.content.meaning', '改动的释义')
      WHERE kind = 'vocabulary'
    `).run();
  } finally {
    database.close();
  }
  manifest.database.sha256 = createHash("sha256").update(readFileSync(path)).digest("hex");
  writeFileSync(join(input.directory, "manifest.json"), JSON.stringify(manifest));
  assert.throws(() => verifyN5AudioPackage(input.directory), /已审文字条目或指纹不匹配/u);
});

test("启动钩子与请求的独立模块共用同一份已校验 N5 包", async (context) => {
  const input = fixture(context);
  writeN5AudioPackage(input);
  const first = mountedN5Manifest(input.directory);
  const routeModule = new URL("../src/content/n5-mounted-content.ts", import.meta.url);
  routeModule.searchParams.set("bundle", "n5-route");
  const { mountedN5Manifest: fromRoute } = await import(routeModule.href) as typeof import("../src/content/n5-mounted-content.ts");
  assert.equal(fromRoute(input.directory), first);

  const another = fixture(context);
  writeN5AudioPackage(another);
  const recording = join(another.directory, "audio", `${another.sha256}.mp3`);
  writeFileSync(recording, "changed audio");
  assert.throws(() => fromRoute(another.directory), /不符合 SHA-256/u);
  writeFileSync(recording, another.bytes);
  assert.notEqual(fromRoute(another.directory), first);
});
