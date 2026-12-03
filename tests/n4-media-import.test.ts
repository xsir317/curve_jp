import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { writeN4ReviewedMedia } from "../tools/import-reviewed-n4-media.ts";
import type { N4AudioReference } from "../tools/build-n4-audio-plan.ts";

const hash = (value: Buffer | string) => createHash("sha256").update(value).digest("hex");
const json = (value: unknown) => Buffer.from(JSON.stringify(value));

function fixture(t: TestContext) {
  const workspaceRoot = mkdtempSync(join(tmpdir(), "curve-n4-media-import-"));
  t.after(() => rmSync(workspaceRoot, { recursive: true, force: true }));
  const local = join(workspaceRoot, ".local");
  const audioRoot = join(local, "review");
  const output = join(local, "content");
  mkdirSync(join(audioRoot, "audio"), { recursive: true });
  const references: N4AudioReference[] = [
    { id: "n4.v001.word", kind: "word", source: "雨", reading: "あめ", zh: "雨", rowId: "V001", sourceFile: "vocabulary.md", sourceLine: 3 },
    { id: "n4.v001.vocabulary-example.1", kind: "vocabulary-example", source: "雨です。", reading: "あめです。", zh: "下雨了。", rowId: "V001", sourceFile: "vocabulary.md", sourceLine: 3, part: 1 },
    { id: "n4.desu.grammar-example.1", kind: "grammar-example", source: "雨です。", reading: "あめです。", zh: "下雨了。", rowId: "desu", sourceFile: "grammar.md", sourceLine: 4, part: 1 },
  ];
  const bytes = Buffer.concat([Buffer.from([255, 251]), Buffer.alloc(240, 1)]);
  const sha256 = hash(bytes);
  const rows = [references.slice(0, 1), references.slice(1)].map((group, index) => {
    const number = `000${index + 1}`;
    const kind = index ? "sentence" : "word";
    const { source, reading } = group[0];
    const id = `n4.${kind}.${hash(JSON.stringify([kind, source, reading])).slice(0, 20)}`;
    const audio = `audio/${number}.mp3`;
    writeFileSync(join(audioRoot, audio), bytes);
    return { id, number, source, reading, expected: reading, references: group.map(({ id }) => ({ id, number })),
      audio, sha256, playable: true, queue: index ? "focus" : "regular", reasons: [], spokenStatus: "matches",
      writtenStatus: "matches", omniStatus: "pending", spokenEvidence: "acoustic", writtenTranscript: source };
  });
  const manifest = { batch: "n4-audio", model: "model", voice: "voice", rows,
    models: { acoustic: "kana-model", acousticRevision: "fixed", written: "written-model" } };
  const { id, number } = rows[1];
  const feedback = { batch: "n4-audio", reviews: [{ id, number, sha256, status: "通过", note: "会话确认" }] };
  return { workspaceRoot, audioRoot, output, references, bytes, sha256, manifest, feedback };
}

test("N4 审定录音独立入库，按 SHA-256 复用文件并保留每一处已审引用和通过依据", (t) => {
  const f = fixture(t);
  const result = writeN4ReviewedMedia({ ...f, manifest: json(f.manifest), feedback: json(f.feedback) });
  assert.equal(result.level, "N4");
  assert.equal(result.recordings, 1);
  assert.equal(result.audioBatch.records, 2);
  assert.equal(result.referenceBatch.records, 3);
  assert.deepEqual(result.approvals, { individual: 1, dualModel: 1, reused: 0 });
  assert.deepEqual(JSON.parse(readFileSync(join(f.output, "manifest.json"), "utf8")), result);
  assert.deepEqual(readFileSync(join(f.output, "audio", `${f.sha256}.mp3`)), f.bytes);
  assert.equal(hash(readFileSync(join(f.output, result.database.file))), result.database.sha256);
  const rebuilt = writeN4ReviewedMedia({ ...f, output: `${f.output}-rebuilt`, references: f.references.toReversed(),
    manifest: json(f.manifest), feedback: json(f.feedback) });
  assert.deepEqual(rebuilt, result);

  const db = new DatabaseSync(join(f.output, result.database.file), { readOnly: true });
  try {
    const rows = db.prepare("SELECT id, payload FROM reviewed_content_records WHERE kind = 'audio' ORDER BY id").all();
    const assets = rows.map(({ payload }) => JSON.parse(String(payload)));
    for (const [index, row] of f.manifest.rows.entries()) {
      const asset = assets.find(({ asset }) => asset.id === row.id);
      assert.equal(asset.recording.path, `audio/${f.sha256}.mp3`);
      assert.deepEqual(asset.targets.map(({ id }: { id: string }) => id), row.references.map(({ id }) => id).sort());
      assert.equal(asset.review.approval.method, index ? "individual" : "dual-model");
      assert.equal(asset.review.decision?.note, index ? "会话确认" : undefined);
    }
  } finally {
    db.close();
  }
  assert.throws(() => writeN4ReviewedMedia({ ...f, manifest: json(f.manifest), feedback: json(f.feedback) }), /已存在/u);
});

test("旧反馈、缺少引用、正文不符或音频损坏都不会产出 N4 暂存包", (t) => {
  const f = fixture(t);
  const input = { ...f, manifest: json(f.manifest), feedback: json(f.feedback) };
  const stale = { ...f.feedback, reviews: [{ ...f.feedback.reviews[0], sha256: "a".repeat(64) }] };
  assert.throws(() => writeN4ReviewedMedia({ ...input, feedback: json(stale) }), /未通过/u);
  assert.throws(() => writeN4ReviewedMedia({ ...input, references: f.references.slice(0, 2) }), /已审引用/u);
  const mismatch = [{ ...f.references[0], source: "飴" }, ...f.references.slice(1)];
  assert.throws(() => writeN4ReviewedMedia({ ...input, references: mismatch }), /原文或假名/u);
  assert.throws(() => writeN4ReviewedMedia({ ...input, output: join(f.workspaceRoot, "content") }), /\.local/u);
  writeFileSync(join(f.audioRoot, "audio/0002.mp3"), "被改写的录音");
  assert.throws(() => writeN4ReviewedMedia(input), /SHA-256/u);
  assert.equal(existsSync(f.output), false);
});
