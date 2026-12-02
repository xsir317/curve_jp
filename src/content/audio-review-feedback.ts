import { createHash } from "node:crypto";
import { readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { z } from "zod";
import { NonBlankText } from "../domain/fields.ts";

const Digest = z.string().regex(/^[0-9a-f]{64}$/u);
const OriginalNumber = z.string().regex(/^0*[1-9][0-9]*$/u);
const AudioFields = { audio: NonBlankText, sha256: Digest };
const Variant = z.object({ ...AudioFields, voice: NonBlankText });
const ReviewManifest = z.object({
  voice: NonBlankText,
  rows: z.array(z.object({
    ...AudioFields,
    queue: z.string().optional(),
    spokenMatch: z.boolean().optional(),
    textMatch: z.boolean().optional(),
    takes: z.array(z.object({
      original: OriginalNumber,
      ids: z.array(z.object({ id: NonBlankText, number: OriginalNumber })).min(1),
      source: NonBlankText,
      reading: NonBlankText,
    })).min(1),
    variants: z.array(Variant).default([]),
    archived: z.array(Variant).default([]),
  })).min(1),
});
const Feedback = z.object({
  sha256: Digest,
  number: z.array(OriginalNumber).min(1),
  status: z.enum(["", "通过", "需修正", "待确认"]),
  note: z.string().default(""),
  originalSha: Digest.optional(),
  voice: NonBlankText.optional(),
});
const Selection = z.record(Digest, z.object({ original: OriginalNumber, sha256: Digest, voice: NonBlankText }));
const batchAuthority = { approvedBy: NonBlankText, approvedOn: z.iso.date(), reason: NonBlankText };
const BatchApproval = z.strictObject({ ...batchAuthority, samples: z.array(Digest).min(1), recordings: z.array(Digest).min(1) });
export const AudioApproval = z.discriminatedUnion("method", [
  z.strictObject({ method: z.literal("individual") }),
  z.strictObject({ method: z.literal("dual-transcription-sampled"),
    batch: z.strictObject({ ...batchAuthority, sha256: Digest, sampleSize: z.number().int().positive() }) }),
]);

type Variant = z.infer<typeof Variant>;
type Feedback = z.infer<typeof Feedback>;
type AudioApproval = z.infer<typeof AudioApproval>;
type ReviewedAsset = { id: string; number: string; source: string; reading: string };
type Recording = { relativePath: string; sha256: string; voice: string };
type Group = { original: Variant; variants: Variant[]; archived: Variant[]; assets: ReviewedAsset[]; dualMatchRegularQueue: boolean };
type IndexedRecording = { group: Group; recording: Variant; kind: "original" | "candidate" | "archived" };
type ReviewStatus = "approved" | "pending" | "needs-revision" | "missing";

function normalizeNumber(number: string) {
  return number.replace(/^0+/u, "");
}

function describeRecording({ audio, sha256, voice }: Variant): Recording {
  return { relativePath: audio, sha256, voice };
}

export function readVerifiedRecording(root: string, audio: string, sha256: string) {
  const parts = audio.split("/");
  if (!audio.endsWith(".mp3") || parts.some((part) => part === "." || part === ".." || !/^[A-Za-z0-9_.-]+$/u.test(part))) {
    throw new Error(`录音路径无效 ${audio}`);
  }
  let file: string;
  try {
    file = realpathSync(resolve(root, ...parts));
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return null;
    throw error;
  }
  const location = relative(root, file);
  if (!location || isAbsolute(location) || location === ".." || location.startsWith(`..${sep}`)) {
    throw new Error(`录音路径越界 ${audio}`);
  }
  if (!statSync(file).isFile()) throw new Error(`录音路径未指向普通文件 ${audio}`);
  const bytes = readFileSync(file);
  if (!bytes.length || createHash("sha256").update(bytes).digest("hex") !== sha256) {
    throw new Error(`录音文件不符合 SHA-256 ${audio}`);
  }
  return bytes;
}

export function evaluateAudioReviewFeedback(input: {
  root: string; manifest: unknown; feedback: unknown; selection?: unknown; batchApproval?: unknown;
}) {
  const manifest = ReviewManifest.parse(input.manifest);
  const feedback = z.array(Feedback).parse(input.feedback);
  const selection = Selection.parse(input.selection === undefined ? {} : input.selection);
  const root = realpathSync(input.root);
  const byNumber = new Map<string, Group>();
  const byDigest = new Map<string, IndexedRecording>();
  const sourceIds = new Set<string>();
  const available = new Map<string, boolean>();
  const groups = manifest.rows.map(({ audio, sha256, takes, variants, archived, queue, spokenMatch, textMatch }) => {
    const original = { audio, sha256, voice: manifest.voice };
    const assets: ReviewedAsset[] = [];
    for (const take of takes) {
      const { ids, source, reading } = take;
      if (!ids.some(({ number }) => normalizeNumber(number) === normalizeNumber(take.original))) {
        throw new Error(`录音清单的原编号不在素材编号中 ${take.original}`);
      }
      for (const { id, number } of ids) assets.push({ id, number, source, reading });
    }
    const group = { original, variants, archived, assets,
      dualMatchRegularQueue: queue === "常规抽听" && spokenMatch === true && textMatch === true };
    for (const { id, number } of assets) {
      const key = normalizeNumber(number);
      if (byNumber.has(key) || sourceIds.has(id)) throw new Error(`录音清单的编号或素材 ID 重复 ${number} ${id}`);
      byNumber.set(key, group);
      sourceIds.add(id);
    }
    const recordSets = [["original", [original]], ["candidate", variants], ["archived", archived]] as const;
    for (const [kind, recordings] of recordSets) {
      for (const recording of recordings) {
        if (byDigest.has(recording.sha256)) throw new Error(`录音清单的指纹重复 ${recording.sha256}`);
        byDigest.set(recording.sha256, { group, recording, kind });
        available.set(recording.sha256, Boolean(readVerifiedRecording(root, recording.audio, recording.sha256)));
      }
    }
    return group;
  });

  const decisions = new Map<string, Feedback>();
  const heldGroups = new Set<Group>();
  const obsolete: (Feedback & { reason: "archived" | "replaced" })[] = [];
  for (const entry of feedback) {
    if (decisions.has(entry.sha256)) throw new Error(`重复反馈 ${entry.sha256}`);
    const group = byNumber.get(normalizeNumber(entry.number[0]));
    const indexed = byDigest.get(entry.sha256);
    if (!group || entry.number.some((number) => byNumber.get(normalizeNumber(number)) !== group) || (indexed && indexed.group !== group)) {
      throw new Error(`反馈编号不匹配 ${entry.number.join("、")}`);
    }
    if (indexed?.kind === "original" && (entry.originalSha || entry.voice)) {
      throw new Error(`原录音反馈包含候选信息 ${entry.number.join("、")}`);
    }
    if (indexed && indexed.kind !== "original" && (entry.originalSha !== group.original.sha256 || entry.voice !== indexed.recording.voice)) {
      throw new Error(`候选反馈的原始指纹或音色不匹配 ${entry.number.join("、")}`);
    }
    if (!indexed) {
      const claimedOriginal = entry.originalSha && byDigest.get(entry.originalSha);
      if (Boolean(entry.originalSha) !== Boolean(entry.voice) || (claimedOriginal &&
        (claimedOriginal.group !== group || claimedOriginal.kind !== "original"))) {
        throw new Error(`过期反馈的原始指纹或音色不匹配 ${entry.number.join("、")}`);
      }
      obsolete.push({ ...entry, reason: "replaced" });
    } else if (indexed.kind === "archived") {
      obsolete.push({ ...entry, reason: "archived" });
    }
    if (entry.status === "需修正" || entry.status === "待确认") heldGroups.add(group);
    decisions.set(entry.sha256, entry);
  }

  for (const [originalSha, chosen] of Object.entries(selection)) {
    const indexed = byDigest.get(chosen.sha256);
    if (indexed?.kind !== "candidate" || indexed.group.original.sha256 !== originalSha || indexed.recording.voice !== chosen.voice ||
      byNumber.get(normalizeNumber(chosen.original)) !== indexed.group) {
      throw new Error(`选定的录音并非该编号的当前候选 ${chosen.original}`);
    }
    if (decisions.get(chosen.sha256)?.status !== "通过") throw new Error(`选定的候选没有对应的当前通过反馈 ${chosen.original}`);
  }

  const sampled = new Set<string>();
  let sampledApproval: AudioApproval | undefined;
  if (input.batchApproval !== undefined) {
    const { samples, recordings, ...authority } = BatchApproval.parse(input.batchApproval);
    for (const digest of recordings) sampled.add(digest);
    if (sampled.size !== recordings.length || new Set(samples).size !== samples.length || samples.some((digest) => sampled.has(digest))) {
      throw new Error("批次放行的录音和抽检样本指纹须分别唯一");
    }
    const eligible = (digest: string) => {
      const indexed = byDigest.get(digest);
      return indexed?.kind === "original" && available.get(digest) === true && indexed.group.dualMatchRegularQueue &&
        !indexed.group.variants.length && !indexed.group.archived.length && !heldGroups.has(indexed.group);
    };
    for (const digest of samples) {
      if (!eligible(digest) || decisions.get(digest)?.status !== "通过") {
        throw new Error(`抽检样本须为符合批次放行条件且人工通过的录音 ${digest}`);
      }
    }
    for (const digest of sampled) {
      if (!eligible(digest)) throw new Error(`录音不符合批次放行条件 ${digest}`);
    }
    const sha256 = createHash("sha256").update(JSON.stringify({
      ...authority, samples: [...samples].sort(), recordings: [...sampled].sort(),
    })).digest("hex");
    sampledApproval = { method: "dual-transcription-sampled", batch: { ...authority, sha256, sampleSize: samples.length } };
  }

  const counts: Record<ReviewStatus, number> = { approved: 0, pending: 0, "needs-revision": 0, missing: 0 };
  let sampledApproved = 0;
  const reusable: (ReviewedAsset & Recording & { originalSha: string; approval: AudioApproval })[] = [];
  const rows = groups.map(({ original, variants, assets }) => {
    const recordings = [original, ...variants];
    const passed = recordings.filter(({ sha256 }) => decisions.get(sha256)?.status === "通过");
    const explicit = Object.hasOwn(selection, original.sha256) ? selection[original.sha256] : undefined;
    if (!explicit && passed.length > 1) throw new Error(`同一录音有多个候选通过，需明确选定 ${assets[0].number}`);
    const individual = explicit ? byDigest.get(explicit.sha256)?.recording : passed[0];
    const acceptedBySamples = sampled.has(original.sha256) ? sampledApproval : undefined;
    const selected = individual ?? (acceptedBySamples ? original : undefined);
    const status: ReviewStatus = !available.get((selected ?? original).sha256) ? "missing"
      : selected ? "approved" : decisions.get(original.sha256)?.status === "需修正" ? "needs-revision" : "pending";
    counts[status]++;
    const approval: AudioApproval | null = status !== "approved" ? null : individual ? { method: "individual" } : acceptedBySamples ?? null;
    if (status === "approved" && selected && approval) {
      if (approval.method === "dual-transcription-sampled") sampledApproved++;
      for (const asset of assets) reusable.push({ ...asset, ...describeRecording(selected), originalSha: original.sha256, approval });
    }
    return {
      originalSha: original.sha256,
      assets,
      status,
      approval,
      approved: status === "approved" && selected ? describeRecording(selected) : null,
      recordings: recordings.map((recording) => ({
        ...describeRecording(recording),
        available: available.get(recording.sha256) === true,
        status: decisions.get(recording.sha256)?.status ?? "",
        note: decisions.get(recording.sha256)?.note ?? "",
      })),
    };
  });
  const missingFiles = [...byDigest.values()].filter(({ recording }) => !available.get(recording.sha256))
    .map(({ group, recording, kind }) => ({ ...describeRecording(recording), originalSha: group.original.sha256, kind }));
  return {
    version: 1,
    summary: { recordings: rows.length, numbers: byNumber.size, feedback: feedback.length, ...counts,
      individualApproved: counts.approved - sampledApproved, sampledApproved,
      obsolete: obsolete.length, missingFiles: missingFiles.length, reusable: reusable.length },
    rows, obsolete, missingFiles, reusable,
  };
}
