import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import { NonBlankText } from "../domain/fields.ts";

const Sha256 = z.string().regex(/^[a-f0-9]{64}$/u);
const TextVersion = z.string().regex(/^[a-f0-9]{16}$/u);
export const FixedListeningId = z.string().regex(/^s\.n5\.full\.m\.[0-9]{3}$/u);
export const FixedRecordingVersion = z.string().regex(/^[a-f0-9]{16}-[a-f0-9]{64}$/u);

const Pilot = z.array(z.strictObject({
  id: FixedListeningId, title: NonBlankText, text: NonBlankText, reading: NonBlankText, zh: NonBlankText,
  audio: z.string().regex(/^audio\/n5-fixed-listening\/review-[0-9]{3}-[a-f0-9]{10}\.mp3$/u),
  prerequisites: z.array(z.strictObject({ type: z.enum(["word", "grammar"]), itemId: NonBlankText })).min(1),
  pendingMappings: z.array(NonBlankText),
  review: z.strictObject({ status: z.literal("approved"), number: z.string().regex(/^[0-9]{3}$/u),
    textVersion: TextVersion, textSha256: Sha256, audioSha256: Sha256 }),
})).min(1);

export type FixedListeningContent = z.infer<typeof Pilot>[number];

export function matchesFixedRecording(bytes: Uint8Array, reviewed: FixedListeningContent) {
  return createHash("sha256").update(bytes).digest("hex") === reviewed.review.audioSha256;
}

export function readFixedListeningPilot() {
  const materials = Pilot.parse(JSON.parse(readFileSync(resolve("content", "n5-fixed-listening.json"), "utf8")));
  const ids = new Set<string>();
  const audio = new Set<string>();
  for (const material of materials) {
    const { id, title, text, reading, zh, review, prerequisites } = material;
    const reviewedPath = "audio/n5-fixed-listening/review-" + review.number + "-" + review.audioSha256.slice(0, 10) + ".mp3";
    if (ids.has(id) || audio.has(material.audio) || material.audio !== reviewedPath ||
        new Set(prerequisites.map(({ itemId }) => itemId)).size !== prerequisites.length ||
        createHash("sha256").update(JSON.stringify([id, title, text, reading, zh])).digest("hex") !== review.textSha256 ||
        !matchesFixedRecording(readFileSync(resolve("content", material.audio)), material)) {
      throw new Error("固定听力素材或试听记录不匹配 " + id);
    }
    ids.add(id);
    audio.add(material.audio);
  }
  return materials;
}
