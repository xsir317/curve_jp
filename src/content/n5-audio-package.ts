import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { AudioApproval, readVerifiedRecording } from "./audio-review-feedback.ts";
import { createReviewedContentBatch, importReviewedContentBatch, reviewedContentDigest, reviewedTextRecord } from "./reviewed-content-db.ts";

const databaseFile = "n5-content.sqlite";
const textBatchId = "n5-full-reviewed-text";
const audioBatchId = "n5-full-reviewed-audio";
const sha256 = z.string().regex(/^[a-f0-9]{64}$/u);
const batchFields = { version: sha256, records: z.number().int().positive() };
const manifestSchema = z.strictObject({
  format: z.literal(1), level: z.literal("N5"),
  database: z.strictObject({ file: z.literal(databaseFile), sha256 }),
  textBatch: z.strictObject({ id: z.literal(textBatchId), ...batchFields }),
  audioBatch: z.strictObject({ id: z.literal(audioBatchId), ...batchFields }),
  recordings: z.number().int().positive(),
});
const audioPayload = z.strictObject({
  asset: z.strictObject({ id: z.string(), number: z.string(), text: z.string(), reading: z.string() }),
  recording: z.strictObject({ path: z.string(), sha256, voice: z.string().min(1) }),
  targets: z.array(z.strictObject({ kind: z.string(), id: z.string(), version: sha256 })).min(1),
  review: z.strictObject({ status: z.literal("approved"), note: z.string(), approval: AudioApproval.optional() }),
});

type TextRow = Parameters<typeof reviewedTextRecord>[0] & { audio: { id: string; text: string; reading: string }[] };
type Recording = { id: string; number: string; source: string; reading: string;
  sha256: string; relativePath: string; voice: string; note: string; approval?: z.infer<typeof AudioApproval> };

const fileSha = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");
const targetKey = (kind: string, id: string) => JSON.stringify([kind, id]);
const recordingPath = (digest: string) => `audio/${digest}.mp3`;

export function writeN5AudioPackage({ directory, audioRoot, rows, recordings }: {
  directory: string; audioRoot: string; rows: TextRow[]; recordings: Recording[];
}) {
  const output = resolve(directory);
  if (existsSync(output)) throw new Error(`内容包目标已存在 ${output}`);
  const parent = realpathSync(dirname(output));
  const sourceRoot = realpathSync(audioRoot);
  const sources = [...new Set(rows.map(({ source }) => source))];
  const textRecords = rows.map(reviewedTextRecord);
  const clips = new Map<string, { text: string; reading: string; targets: z.infer<typeof audioPayload>["targets"] }>();
  for (const [index, row] of rows.entries()) {
    const { kind, id, version } = textRecords[index];
    for (const clip of row.audio) {
      const match = clips.get(clip.id) ?? { text: clip.text, reading: clip.reading, targets: [] };
      if (match.text !== clip.text || match.reading !== clip.reading) throw new Error(`已审素材版本冲突 ${clip.id}`);
      match.targets.push({ kind, id, version });
      clips.set(clip.id, match);
    }
  }
  const audioIds = new Set<string>();
  const audioRecords = recordings.map(({ id, number, source, reading, sha256: digest, voice, note, approval }) => {
    const clip = clips.get(id);
    if (!clip || clip.text !== source || clip.reading !== reading) throw new Error(`录音和已审正文或注音不匹配 ${id}`);
    if (audioIds.has(id)) throw new Error(`录音素材重复 ${id}`);
    audioIds.add(id);
    const payload = audioPayload.parse({ asset: { id, number, text: source, reading },
      recording: { path: recordingPath(digest), sha256: digest, voice }, targets: clip.targets,
      review: { status: "approved", note, ...(approval ? { approval } : {}) } });
    return { kind: "audio", id, version: reviewedContentDigest(payload), payload };
  });
  if (!audioRecords.length) throw new Error("内容包必须含已通过的录音");
  const textBatch = createReviewedContentBatch(textBatchId, sources, textRecords);
  const audioReviewSource = recordings.some(({ approval }) => approval?.method === "dual-transcription-sampled")
    ? "N5 人工试听和双模型一致抽检放行" : "N5 人工试听复核";
  const audioBatch = createReviewedContentBatch(audioBatchId, [textBatch.version, audioReviewSource], audioRecords);
  const staging = mkdtempSync(join(parent, `.${basename(output)}-`));
  try {
    mkdirSync(join(staging, "audio"));
    const written = new Set<string>();
    for (const { sha256: digest, relativePath } of recordings) {
      if (written.has(digest)) continue;
      const bytes = readVerifiedRecording(sourceRoot, relativePath, digest);
      if (!bytes) throw new Error(`缺少已通过的录音 ${relativePath}`);
      writeFileSync(join(staging, recordingPath(digest)), bytes, { flag: "wx" });
      written.add(digest);
    }
    const path = join(staging, databaseFile);
    const database = new DatabaseSync(path);
    try {
      importReviewedContentBatch(database, textBatch);
      importReviewedContentBatch(database, audioBatch);
    } finally {
      database.close();
    }
    const manifest = manifestSchema.parse({ format: 1, level: "N5", database: { file: databaseFile, sha256: fileSha(path) },
      textBatch: { id: textBatch.id, version: textBatch.version, records: textRecords.length },
      audioBatch: { id: audioBatch.id, version: audioBatch.version, records: audioRecords.length }, recordings: written.size });
    writeFileSync(join(staging, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", { flag: "wx" });
    verifyN5AudioPackage(staging);
    renameSync(staging, join(parent, basename(output)));
    return manifest;
  } finally {
    if (dirname(staging) === parent && existsSync(staging)) rmSync(staging, { recursive: true });
  }
}

export function verifyN5AudioPackage(directory: string) {
  const root = realpathSync(directory);
  const manifest = manifestSchema.parse(JSON.parse(readFileSync(join(root, "manifest.json"), "utf8")));
  const path = join(root, databaseFile);
  if (!lstatSync(path).isFile() || fileSha(path) !== manifest.database.sha256) throw new Error("内容库指纹不匹配");
  const database = new DatabaseSync(path, { readOnly: true });
  const files = new Set<string>();
  try {
    if (database.prepare("PRAGMA quick_check").get()?.quick_check !== "ok") throw new Error("内容库 SQLite 完整性检查失败");
    const select = database.prepare(`SELECT kind, id, version, payload FROM reviewed_content_records WHERE batch_id = ? AND batch_version = ?`);
    const text = select.all(manifest.textBatch.id, manifest.textBatch.version);
    const audio = select.all(manifest.audioBatch.id, manifest.audioBatch.version);
    if (text.length !== manifest.textBatch.records || audio.length !== manifest.audioBatch.records) throw new Error("内容库批次或条数不匹配");
    for (const { id, version, payload } of text) {
      const value = JSON.parse(String(payload));
      if (value?.review?.status !== "approved" || version !== reviewedContentDigest(value)) {
        throw new Error(`已审文字条目或指纹不匹配 ${id}`);
      }
    }
    const versions = new Map(text.map(({ kind, id, version }) => [targetKey(String(kind), String(id)), version]));
    for (const { kind, id, version, payload } of audio) {
      const value = audioPayload.parse(JSON.parse(String(payload)));
      const { recording, targets } = value;
      if (kind !== "audio" || id !== value.asset.id || version !== reviewedContentDigest(value) ||
        targets.some((target) => versions.get(targetKey(target.kind, target.id)) !== target.version)) {
        throw new Error(`录音的已审正文版本不匹配 ${id}`);
      }
      if (recording.path !== recordingPath(recording.sha256)) throw new Error(`录音地址与指纹不匹配 ${id}`);
      if (!files.has(recording.path) && !readVerifiedRecording(root, recording.path, recording.sha256)) {
        throw new Error(`缺少已通过的录音 ${recording.path}`);
      }
      files.add(recording.path);
    }
  } finally {
    database.close();
  }
  const actual = readdirSync(join(root, "audio"));
  if (actual.length !== manifest.recordings || files.size !== manifest.recordings ||
    actual.some((entry) => !files.has(`audio/${entry}`))) throw new Error("音频文件与内容库清单不匹配");
  return manifest;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    if (process.argv.length !== 3) throw new Error("用法 node src/content/n5-audio-package.ts <内容包目录>");
    console.log(JSON.stringify(verifyN5AudioPackage(process.argv[2])));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
