import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { readVerifiedRecording } from "../src/content/audio-review-feedback.ts";
import { createReviewedContentBatch, importReviewedContentBatch, reviewedContentDigest, reviewedTextRecord } from "../src/content/reviewed-content-db.ts";
import { readN4AudioReferences, type N4AudioReference } from "./build-n4-audio-plan.ts";
import { evaluateN4AudioFeedback } from "./import-n4-audio-feedback.ts";

const databaseFile = "n4-reviewed-media.sqlite";
const digest = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const decodeJson = (bytes: Buffer): unknown => JSON.parse(bytes.toString("utf8").replace(/^\uFEFF/u, ""));

function compareIds(a: { id: string }, b: { id: string }) {
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}

function inside(root: string, path: string) {
  const difference = relative(root, path);
  return !isAbsolute(difference) && difference !== ".." && !difference.startsWith(`..${sep}`);
}

type ImportInput = {
  workspaceRoot: string;
  output: string;
  audioRoot: string;
  reuseRoot?: string;
  manifest: Buffer;
  feedback: Buffer;
  references: N4AudioReference[];
};

export function writeN4ReviewedMedia(input: ImportInput) {
  const workspace = realpathSync(input.workspaceRoot);
  const local = realpathSync(join(workspace, ".local"));
  const destination = resolve(workspace, input.output);
  const parent = realpathSync(dirname(destination));
  const output = join(parent, basename(destination));
  if (local === workspace || !inside(workspace, local) || !inside(local, parent)) {
    throw new Error("N4 素材暂存包只能写入本项目的 .local 目录。");
  }
  if (existsSync(output)) throw new Error(`N4 素材暂存包目标已存在 ${output}`);

  const audioRoot = realpathSync(input.audioRoot);
  const reviewDigest = digest(input.manifest);
  const feedbackDigest = digest(input.feedback);
  const acceptance = evaluateN4AudioFeedback({ root: audioRoot, reuseRoot: input.reuseRoot ?? workspace,
    manifest: decodeJson(input.manifest), feedback: decodeJson(input.feedback) });
  if (acceptance.batch !== "n4-audio") throw new Error("仅支持 N4 试听批次导入。");
  if (acceptance.summary.approved !== acceptance.summary.recordings) {
    throw new Error("N4 录音尚有未通过或缺失的条目，无法生成审定素材暂存包。");
  }

  const references = input.references.toSorted(compareIds);
  const byId = new Map<string, { reference: N4AudioReference; version: string }>();
  const referenceRecords = references.map((reference) => {
    if (byId.has(reference.id)) throw new Error(`N4 已审引用重复 ${reference.id}`);
    const record = reviewedTextRecord({ kind: "audio-reference", id: reference.id, source: reference.sourceFile,
      reviewVersion: reviewedContentDigest(reference), note: "N4 已审词头、例句和听读原文", content: reference });
    byId.set(reference.id, { reference, version: record.version });
    return record;
  });
  const referenceBatch = createReviewedContentBatch("n4-reviewed-media-references", [reviewedContentDigest(references)], referenceRecords);

  const bound = new Set<string>();
  const recordings = new Map<string, string>();
  const audioRecords = acceptance.rows.map(({ id, number, source, reading, references, audio, sha256, approval, decision, reusedFrom }) => {
    if (!audio || !sha256 || !approval) throw new Error(`#${number} 缺少已审录音文件或通过依据。`);
    const targets = references.map(({ id: ref }) => {
      const match = byId.get(ref);
      if (!match || bound.has(ref)) throw new Error(`#${number} 的已审引用不存在或绑定重复 ${ref}`);
      if (match.reference.source !== source || match.reference.reading !== reading ||
          id.startsWith("n4.word.") !== (match.reference.kind === "word")) {
        throw new Error(`#${number} 录音与已审引用的原文或假名不符 ${ref}`);
      }
      bound.add(ref);
      return { kind: "audio-reference", id: ref, version: match.version };
    }).sort(compareIds);
    if (!recordings.has(sha256)) recordings.set(sha256, audio);
    const payload = { asset: { id, number, text: source, reading },
      recording: { path: `audio/${sha256}.mp3`, sha256, sourcePath: audio }, targets,
      review: { status: "approved", approval, decision, ...(reusedFrom && { reusedFrom }) } };
    return { kind: "audio", id, version: reviewedContentDigest(payload), payload };
  });
  if (bound.size !== byId.size) throw new Error(`仍有 ${byId.size - bound.size} 处已审引用未绑定录音。`);
  const audioBatch = createReviewedContentBatch("n4-reviewed-media-audio", [referenceBatch.version, reviewDigest, feedbackDigest], audioRecords);

  const stage = mkdtempSync(join(parent, ".n4-media-"));
  try {
    mkdirSync(join(stage, "audio"));
    for (const [sha256, original] of recordings) {
      const bytes = readVerifiedRecording(audioRoot, original, sha256);
      if (!bytes) throw new Error(`缺少通过验收的 N4 音频 ${original}`);
      writeFileSync(join(stage, "audio", `${sha256}.mp3`), bytes, { flag: "wx" });
    }
    const databasePath = join(stage, databaseFile);
    const database = new DatabaseSync(databasePath);
    try {
      if (importReviewedContentBatch(database, referenceBatch) !== referenceRecords.length ||
          importReviewedContentBatch(database, audioBatch) !== audioRecords.length ||
          database.prepare("PRAGMA quick_check").get()?.quick_check !== "ok") {
        throw new Error("N4 素材暂存 SQLite 条数或完整性不符。");
      }
    } finally {
      database.close();
    }
    const describeBatch = ({ id, version, records }: typeof referenceBatch) => ({ id, version, records: records.length });
    const manifest = { format: 1, level: "N4", purpose: "reviewed-media-staging",
      database: { file: databaseFile, sha256: digest(readFileSync(databasePath)) },
      referenceBatch: describeBatch(referenceBatch), audioBatch: describeBatch(audioBatch), recordings: recordings.size,
      approvals: { individual: acceptance.summary.individualApproved, dualModel: acceptance.summary.machineApproved,
        reused: acceptance.summary.reusedApproved },
      review: { batch: acceptance.batch, manifestSha256: reviewDigest, feedbackSha256: feedbackDigest, models: acceptance.models } };
    writeFileSync(join(stage, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", { flag: "wx" });
    if (existsSync(output)) throw new Error(`N4 素材暂存包目标已存在 ${output}`);
    renameSync(stage, output);
    return manifest;
  } finally {
    if (existsSync(stage) && dirname(realpathSync(stage)) === parent) rmSync(stage, { recursive: true });
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    const { values } = parseArgs({ options: { review: { type: "string" }, feedback: { type: "string" },
      output: { type: "string" }, "reuse-root": { type: "string" } } });
    if (!values.review || !values.feedback || !values.output) {
      throw new Error("用法：node tools/import-reviewed-n4-media.ts --review=REVIEW --feedback=FEEDBACK --output=.local/PACKAGE [--reuse-root=DIR]");
    }
    const draft = (file: string) => readFileSync(new URL(`../docs/content-staging/n4/draft/${file}.md`, import.meta.url), "utf8");
    const references = readN4AudioReferences({ vocabulary: draft("vocabulary"), grammar: draft("grammar"), materials: draft("materials") });
    const manifest = writeN4ReviewedMedia({ workspaceRoot: process.cwd(), output: values.output,
      audioRoot: dirname(resolve(values.review)), reuseRoot: values["reuse-root"], manifest: readFileSync(values.review),
      feedback: readFileSync(values.feedback), references });
    console.log(JSON.stringify(manifest, null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
