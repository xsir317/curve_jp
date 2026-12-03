import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { readVerifiedRecording } from "../src/content/audio-review-feedback.ts";
import { verifyApprovedKanaRecording } from "./n4-approved-kana.mjs";

const ReviewNumber = z.string().regex(/^(?!0000)\d{4}$/u);
const AssetId = z.string().regex(/^n4\.(word|sentence)\.[a-f0-9]{20}$/u);
const ReferenceId = z.string().regex(/^n4\.[a-z0-9][a-z0-9.-]*$/u);
const Digest = z.string().regex(/^[a-f0-9]{64}$/u);
const NonBlank = z.string().refine((value) => value.trim().length > 0);
const ReuseSource = z.union([
  z.object({ kind: z.literal("kana"), id: NonBlank, sha256: Digest, path: NonBlank }),
  z.object({ kind: z.never().optional(), id: NonBlank, number: z.string().regex(/^\d{3}$/u), sha256: Digest, path: NonBlank }),
]);
const Row = z.object({
  id: AssetId, number: ReviewNumber, source: NonBlank, reading: NonBlank, expected: NonBlank.nullable().optional(),
  references: z.array(z.object({ id: ReferenceId, number: ReviewNumber })).min(1),
  queue: z.enum(["priority", "focus", "regular", "reused", "pending"]),
  audio: NonBlank.nullable(), sha256: Digest.nullable(), playable: z.boolean(),
  spokenStatus: NonBlank, writtenStatus: NonBlank, omniStatus: NonBlank,
  writtenTranscript: z.string().nullable().optional(),
  spokenEvidence: z.enum(["acoustic", "omni"]).nullable(), writtenVariantConfirmed: z.boolean().optional(), reasons: z.array(z.string()),
  reusedFrom: ReuseSource.optional(),
  previousAssets: z.array(z.object({ source: NonBlank, reading: NonBlank, sha256: Digest })).optional(),
});
const Manifest = z.object({
  batch: NonBlank, model: NonBlank, voice: NonBlank, rows: z.array(Row).min(1),
  models: z.object({ acoustic: NonBlank, acousticRevision: NonBlank, written: NonBlank, omni: NonBlank.optional() }),
});
const FeedbackEntry = z.object({
  id: AssetId, number: ReviewNumber, sha256: Digest, status: z.enum(["通过", "需修正", "待确认", ""]), note: z.string(),
});
const Feedback = z.object({ batch: NonBlank, reviews: z.array(FeedbackEntry) });

type Row = z.infer<typeof Row>;
type FeedbackEntry = z.infer<typeof FeedbackEntry>;
type Models = z.infer<typeof Manifest>["models"];
type Approval = { method: "individual" } | { method: "reused-n5" | "reused-kana" } |
  { method: "dual-model"; models: [string, string]; evidence: "spoken-and-written" | "spoken-and-spoken" };
type ReviewStatus = "approved" | "pending" | "needs-revision" | "missing";

function assetId(kind: string, source: string, reading: string) {
  const digest = createHash("sha256").update(JSON.stringify([kind, source, reading])).digest("hex");
  return `n4.${kind}.${digest.slice(0, 20)}`;
}

function validateManifestRows(rows: Row[]) {
  const numbers = new Set<string>();
  const ids = new Set<string>();
  const referenceIds = new Set<string>();
  for (const row of rows) {
    const { id, number, source, reading, references, audio, sha256, queue, playable, reusedFrom } = row;
    const kind = id.split(".")[1];
    if (numbers.has(number) || ids.has(id) || id !== assetId(kind, source, reading)) {
      throw new Error(`#${number} 试听编号或素材 ID 不符，或被重复使用。`);
    }
    numbers.add(number);
    ids.add(id);
    for (const reference of references) {
      if (reference.number !== number || referenceIds.has(reference.id)) throw new Error(`#${number} 引用编号或素材 ID 不符。`);
      referenceIds.add(reference.id);
    }
    if (Boolean(audio) !== Boolean(sha256) || (!audio && playable) || (queue !== "pending" && !playable)) {
      throw new Error(`#${number} 试听清单的录音和筛查状态不符。`);
    }
    if (audio && audio !== `audio/${number}.mp3`) {
      const parts = audio.split("/");
      const legacyName = `${String(parseInt(number, 10)).padStart(3, "0")}.mp3`;
      if (parts.length !== 2 || !/^[a-z0-9][a-z0-9-]*$/u.test(parts[0]) || parts[1] !== legacyName) {
        throw new Error(`#${number} 录音路径无效 ${audio}`);
      }
    }
    if ((queue === "reused" && !reusedFrom) || (reusedFrom && (sha256 && reusedFrom.sha256 !== sha256 ||
      queue !== "reused" && queue !== "pending"))) {
      throw new Error(`#${number} 与录音复用元数据不符。`);
    }
  }
}

function indexFeedback(rows: Row[], reviews: FeedbackEntry[]) {
  const byNumber = new Map(rows.map((row) => [row.number, row]));
  const currentDigests = new Set(rows.flatMap(({ sha256 }) => sha256 ? [sha256] : []));
  const seen = new Set<string>();
  const current = new Map<string, FeedbackEntry>();
  const requireNewListen = new Set<string>();
  const obsolete: (FeedbackEntry & { reason: "replaced" })[] = [];
  for (const entry of reviews) {
    const row = byNumber.get(entry.number);
    if (!row || (row.id !== entry.id && !row.previousAssets?.some(({ source, reading, sha256 }) =>
      sha256 === entry.sha256 && assetId(row.id.split(".")[1], source, reading) === entry.id))) {
      throw new Error(`#${entry.number} 反馈编号或素材 ID 不符。`);
    }
    const key = `${entry.number}:${entry.sha256}`;
    if (seen.has(key)) throw new Error(`#${entry.number} 反馈重复。`);
    seen.add(key);
    if (entry.id === row.id && entry.sha256 === row.sha256) {
      current.set(entry.number, entry);
    } else {
      if (currentDigests.has(entry.sha256)) throw new Error(`#${entry.number} 反馈指纹属于其他素材。`);
      obsolete.push({ ...entry, reason: "replaced" });
      if (entry.status === "需修正" || entry.status === "待确认") requireNewListen.add(entry.number);
    }
  }
  return { current, requireNewListen, obsolete };
}

function screenedApproval(row: Row, models: Models): Extract<Approval, { method: "dual-model" }> {
  const acousticAgrees = row.spokenEvidence === "acoustic" && row.spokenStatus === "matches" &&
    ["pending", "matches"].includes(row.omniStatus);
  const omniAgrees = row.spokenEvidence === "omni" && row.omniStatus === "matches";
  const spokenModel = acousticAgrees ? models.acoustic : omniAgrees ? models.omni : undefined;
  if (!row.reasons.length && spokenModel && row.writtenStatus === "matches" && spokenModel !== models.written) {
    return { method: "dual-model", models: [spokenModel, models.written], evidence: "spoken-and-written" };
  }
  if (!row.reasons.length && row.writtenVariantConfirmed === true && row.writtenStatus === "differs" && acousticAgrees &&
    row.omniStatus === "matches" && models.omni && models.acoustic !== models.omni) {
    return { method: "dual-model", models: [models.acoustic, models.omni], evidence: "spoken-and-spoken" };
  }
  throw new Error(`#${row.number} 常规项缺少一致的双模型证据。`);
}

function evaluateRow(row: Row, root: string, reuseRoot: string, models: Models, decision: FeedbackEntry | undefined,
  requireNewListen: boolean): { status: ReviewStatus; approval: Approval | null } {
  const { audio, sha256, queue, reusedFrom } = row;
  const screened = queue === "regular" ? screenedApproval(row, models) : null;
  if (audio && sha256 && !readVerifiedRecording(root, audio, sha256)) return { status: "missing", approval: null };
  if (decision?.status === "需修正") return { status: "needs-revision", approval: null };
  if (queue === "pending" || decision?.status === "待确认") return { status: "pending", approval: null };
  if (queue === "reused" && reusedFrom) {
    if (reusedFrom.kind === "kana") {
      return verifyApprovedKanaRecording(reuseRoot, row) ? { status: "approved", approval: { method: "reused-kana" } } :
        { status: "missing", approval: null };
    }
    if (!readVerifiedRecording(reuseRoot, reusedFrom.path, reusedFrom.sha256)) return { status: "missing", approval: null };
    return { status: "approved", approval: { method: "reused-n5" } };
  }
  if (decision?.status === "通过") return { status: "approved", approval: { method: "individual" } };
  if (screened && !requireNewListen) return { status: "approved", approval: screened };
  return { status: "pending", approval: null };
}

export function evaluateN4AudioFeedback(input: { root: string; reuseRoot?: string; manifest: unknown; feedback?: unknown }) {
  const manifest = Manifest.parse(input.manifest);
  const feedback = Feedback.parse(input.feedback ?? { batch: manifest.batch, reviews: [] });
  if (manifest.batch !== feedback.batch) throw new Error("试听清单与反馈批次不符。");
  validateManifestRows(manifest.rows);
  const { current, requireNewListen, obsolete } = indexFeedback(manifest.rows, feedback.reviews);
  const root = realpathSync(input.root);
  const reuseRoot = realpathSync(input.reuseRoot ?? process.cwd());
  const rows = manifest.rows.map((row) => {
    const decision = current.get(row.number);
    const needsNewListen = requireNewListen.has(row.number);
    const result = evaluateRow(row, root, reuseRoot, manifest.models, decision, needsNewListen);
    const { number, id, references, source, reading, audio, sha256, queue, reusedFrom, writtenStatus, writtenTranscript,
      spokenStatus, omniStatus, writtenVariantConfirmed } = row;
    return { number, id, references, source, reading, audio, sha256, queue, ...result, decision: decision ?? null,
      screening: { spokenStatus, writtenStatus, writtenTranscript: writtenTranscript ?? null, omniStatus,
        writtenVariantConfirmed: writtenVariantConfirmed === true },
      needsNewListen: needsNewListen && result.status !== "approved", ...(reusedFrom && { reusedFrom }) };
  });
  const statuses: Record<ReviewStatus, number> = { approved: 0, pending: 0, "needs-revision": 0, missing: 0 };
  const approvals: Record<Approval["method"], number> = { individual: 0, "dual-model": 0, "reused-n5": 0, "reused-kana": 0 };
  for (const { status, approval } of rows) {
    statuses[status]++;
    if (approval) approvals[approval.method]++;
  }
  return { version: 1, batch: manifest.batch, model: manifest.model, voice: manifest.voice, models: manifest.models,
    summary: { recordings: rows.length, references: rows.reduce((total, row) => total + row.references.length, 0),
      feedback: feedback.reviews.length, obsolete: obsolete.length, ...statuses,
      individualApproved: approvals.individual, machineApproved: approvals["dual-model"],
      reusedApproved: approvals["reused-n5"] + approvals["reused-kana"] },
    rows, obsolete };
}

function readJson(file: string): unknown {
  return JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/u, ""));
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [manifestPath, feedbackPath, ...extra] = process.argv.slice(2);
  if (!manifestPath || extra.length) {
    console.error("用法：node tools/import-n4-audio-feedback.ts <review.json> [本批网页反馈.json]");
    process.exitCode = 2;
  } else {
    try {
      const result = evaluateN4AudioFeedback({ root: dirname(resolve(manifestPath)), manifest: readJson(manifestPath),
        feedback: feedbackPath ? readJson(feedbackPath) : undefined });
      console.log(JSON.stringify(result, null, 2));
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    }
  }
}
