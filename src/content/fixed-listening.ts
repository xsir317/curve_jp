import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { NonBlankText } from "../domain/fields.ts";
import { mountedN5Manifest, readMountedN5Materials, readMountedN5Text } from "./n5-mounted-content.ts";
import { FixedListeningId, FixedListeningMappings, readN5FixedListeningMappings } from "./n5-fixed-listening-supplement.ts";
export { FixedListeningId };

const Sha256 = z.string().regex(/^[a-f0-9]{64}$/u);
const TextVersion = z.string().regex(/^[a-f0-9]{16}$/u);
const ReviewNumber = z.string().regex(/^[0-9]{3}$/u);
export const FixedRecordingVersion = z.string().regex(/^[a-f0-9]{16}-[a-f0-9]{64}$/u);

const Pilot = z.array(z.strictObject({
  id: FixedListeningId, title: NonBlankText, text: NonBlankText, reading: NonBlankText, zh: NonBlankText,
  audio: z.string().regex(/^audio\/n5-fixed-listening\/review-[0-9]{3}-[a-f0-9]{10}\.mp3$/u),
  prerequisites: z.array(z.strictObject({ type: z.enum(["word", "grammar"]), itemId: NonBlankText })).min(1),
  pendingMappings: z.array(NonBlankText),
  review: z.strictObject({ status: z.literal("approved"), number: ReviewNumber,
    textVersion: TextVersion, textSha256: Sha256, audioSha256: Sha256 }),
})).min(1);

const SelfCheck = z.object({ prompt: NonBlankText, accepted: z.array(NonBlankText).min(1),
  options: z.array(NonBlankText).min(2).optional() }).refine(({ accepted, options }) =>
  !options || new Set(options).size === options.length && accepted.every((answer) => options.includes(answer)));
const ReviewedMaterial = z.object({
  content: z.object({ id: FixedListeningId, title: NonBlankText, text: NonBlankText, reading: NonBlankText,
    zh: NonBlankText, checks: z.array(SelfCheck).min(1), production: SelfCheck }),
  review: z.object({ status: z.literal("approved"), version: TextVersion }),
});
export type FixedListeningContent = z.infer<typeof Pilot>[number] & { exercises?: z.infer<typeof SelfCheck>[] };

function textHash({ id, title, text, reading, zh }: Pick<FixedListeningContent, "id" | "title" | "text" | "reading" | "zh">) {
  return createHash("sha256").update(JSON.stringify([id, title, text, reading, zh])).digest("hex");
}

export function matchesFixedRecording(bytes: Uint8Array, reviewed: FixedListeningContent) {
  return createHash("sha256").update(bytes).digest("hex") === reviewed.review.audioSha256;
}

export function readFixedListeningPilot() {
  const path = resolve("content", "audio", "n5-fixed-listening.json");
  const materials = Pilot.parse(JSON.parse(readFileSync(path, "utf8")));
  const ids = new Set<string>();
  const audio = new Set<string>();
  for (const material of materials) {
    const { id, review, prerequisites } = material;
    const reviewedPath = "audio/n5-fixed-listening/review-" + review.number + "-" + review.audioSha256.slice(0, 10) + ".mp3";
    if (ids.has(id) || audio.has(material.audio) || material.audio !== reviewedPath ||
        new Set(prerequisites.map(({ itemId }) => itemId)).size !== prerequisites.length ||
        textHash(material) !== review.textSha256 ||
        !matchesFixedRecording(readFileSync(resolve("content", material.audio)), material)) {
      throw new Error("固定听力素材或试听记录不匹配 " + id);
    }
    ids.add(id);
    audio.add(material.audio);
  }
  return materials;
}

function mountedMappings(directory: string) {
  const manifest = mountedN5Manifest(directory);
  const database = new DatabaseSync(join(directory, manifest.database.file), { readOnly: true });
  try {
    return readN5FixedListeningMappings(database, manifest.textBatch.version, readMountedN5Text(directory, "material")) ??
      JSON.parse(readFileSync(resolve("content", "n5-fixed-listening-prerequisites.json"), "utf8")) as unknown;
  } finally {
    database.close();
  }
}

export function readMountedFixedListening(directory: string, input: unknown = mountedMappings(directory)): FixedListeningContent[] {
  const materials = readMountedN5Materials(directory);
  const seen = new Set<string>();
  return FixedListeningMappings.parse(input).map(({ id, words, grammar, pendingMappings }) => {
    if (seen.has(id) || !words.length || new Set([...words, ...grammar]).size !== words.length + grammar.length) {
      throw new Error("固定听力先修映射重复或为空 " + id);
    }
    seen.add(id);
    const row = materials.get(id);
    if (!row) throw new Error("缺少固定听力的已审正文或录音 " + id);
    const { content: { checks, production, ...text }, review: { version } } = ReviewedMaterial.parse(row.payload);
    if (text.id !== id || row.asset.text !== text.text || row.asset.reading !== text.reading) {
      throw new Error("固定听力录音与已审正文或读音不一致 " + id);
    }
    const prerequisites = [
      ...words.map((itemId) => ({ type: "word" as const, itemId })),
      ...grammar.map((itemId) => ({ type: "grammar" as const, itemId })),
    ];
    return { ...text, audio: row.audio, prerequisites, pendingMappings, exercises: [...checks, production],
      review: { status: "approved", number: ReviewNumber.parse(row.asset.number), textVersion: version,
        textSha256: textHash(text), audioSha256: row.audioSha256 } };
  });
}
