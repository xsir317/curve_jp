import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import type { Material } from "../domain/content.ts";
import type { MountedN5Audio } from "./n5-mounted-content.ts";

type Example = Pick<Material, "id" | "text" | "reading" | "zh">;
type Link = { kind: string; id: string; version: string };
const LegacyRecording = z.object({
  id: z.string(), text: z.string(), reading: z.string(),
  audio: z.string().regex(/^audio\/n5\/[a-z0-9._-]+\.mp3$/u), sha256: z.string().regex(/^[a-f0-9]{64}$/u),
});
const LegacyApproval = z.object({ recordings: z.array(LegacyRecording) });
let approvedLegacyRecordings: ReadonlyMap<string, z.infer<typeof LegacyRecording>> | undefined;

function legacyRecordings() {
  if (!approvedLegacyRecordings) {
    const path = resolve("content", "audio", "n5-legacy-reviewed-audio.json");
    const { recordings } = LegacyApproval.parse(JSON.parse(readFileSync(path, "utf8")));
    approvedLegacyRecordings = new Map(recordings.map((row) => [row.id, row]));
  }
  return approvedLegacyRecordings;
}

function approvedLegacyAudio(material?: Material) {
  if (!material?.audio) return undefined;
  const approved = legacyRecordings().get(material.id);
  if (approved?.text !== material.text || approved.reading !== material.reading || approved.audio !== material.audio) {
    return undefined;
  }
  const digest = createHash("sha256").update(readFileSync(resolve("content", approved.audio))).digest("hex");
  if (digest !== approved.sha256) throw new Error(`旧试听定稿的录音指纹不符 ${material.id}`);
  return approved.audio;
}

export function checkReviewedLegacyAudioBindings(materials: readonly Material[]) {
  for (const material of materials) {
    if (material.audio?.startsWith("audio/n5/") && legacyRecordings().has(material.id) &&
        approvedLegacyAudio(material) !== material.audio) throw new Error(`旧试听定稿与正式目录不符 ${material.id}`);
  }
}

export function findReviewedN5ExampleAudio(recordings: ReadonlyMap<string, MountedN5Audio>, target: Link, example: Example) {
  const recording = recordings.get(example.id);
  if (!recording?.targets.some(({ kind, id, version }) => kind === target.kind && id === target.id && version === target.version)) {
    return undefined;
  }
  if (recording.asset.text !== example.text || recording.asset.reading !== example.reading.replace(/[「」]/gu, "")) {
    throw new Error(`复核例句与录音的原文或假名不符 ${example.id}`);
  }
  return recording.audio;
}

export function mergeReviewedN5Example(materials: Map<string, Material>, example: Example, targetId: string, audio?: string) {
  const { id, text, reading, zh } = example;
  const previous = materials.get(id);
  if (previous && (previous.text !== text || previous.reading !== reading || previous.zh !== zh)) {
    throw new Error(`复核例句的稳定编号指向不同正文 ${id}`);
  }
  const selectedAudio = previous?.review.status === "approved" ? previous.audio ?? audio : audio ?? approvedLegacyAudio(previous);
  const items = previous?.items.includes(targetId) ? previous.items : [...(previous?.items ?? []), targetId];
  const review = previous?.review.status === "approved" ? previous.review : {
    status: "approved" as const, reviewers: ["N5 全量文字复核"],
  };
  const material: Material = {
    id, text, reading, zh, kind: previous?.kind ?? "sentence", domain: previous?.domain ?? "日常",
    source: previous?.source ?? "curated", items, review, ...(selectedAudio && { audio: selectedAudio }),
  };
  materials.set(id, material);
  return material;
}
