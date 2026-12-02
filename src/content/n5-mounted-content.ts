import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { ExplanationSchema, KnowledgePointSchema, MaterialSchema, StarterLessonSchema } from "../domain/content.ts";
import { NonBlankText } from "../domain/fields.ts";
import type { ContentCatalog } from "./load.ts";
import { verifyN5AudioPackage } from "./n5-audio-package.ts";

const sqlBinding = z.object({
  asset: z.object({ id: NonBlankText, text: NonBlankText, reading: NonBlankText }),
  recording: z.object({ path: z.string(), sha256: z.string().regex(/^[a-f0-9]{64}$/u) }),
  review: z.object({ status: z.literal("approved") }),
});
const continuation = z.strictObject({
  knowledgePoints: z.array(KnowledgePointSchema),
  explanations: z.array(ExplanationSchema).default([]),
  materials: z.array(MaterialSchema.omit({ audio: true }).extend({ audioMaterialId: NonBlankText })),
  starterLessons: z.array(StarterLessonSchema),
  vocabularyAudio: z.array(z.strictObject({
    form: NonBlankText, reading: NonBlankText, items: z.array(NonBlankText).min(1), audioMaterialId: NonBlankText,
  })).default([]),
});

type Binding = z.output<typeof sqlBinding>;
type MountedPackage = { byId: Map<string, Binding>; byDigest: Map<string, string> };
const mountedPackages = new Map<string, MountedPackage>();
export const mountedN5AudioCategory = "n5review";
const mountedPath = /^audio\/n5review\/([a-f0-9]{64})\.mp3$/u;

function readMountedPackage(directory: string): MountedPackage {
  const root = resolve(directory);
  const cached = mountedPackages.get(root);
  if (cached) return cached;
  // Each configured directory is an immutable content version, validated once per process.
  const manifest = verifyN5AudioPackage(root);
  const db = new DatabaseSync(join(root, manifest.database.file), { readOnly: true });
  const byId = new Map<string, Binding>();
  const byDigest = new Map<string, string>();
  try {
    const data = db.prepare(`SELECT payload FROM reviewed_content_records
      WHERE batch_id = ? AND batch_version = ? AND kind = 'audio'`).all(manifest.audioBatch.id, manifest.audioBatch.version);
    for (const { payload } of data) {
      const row = sqlBinding.parse(JSON.parse(String(payload)));
      byId.set(row.asset.id, row);
      byDigest.set(row.recording.sha256, join(root, row.recording.path));
    }
  } finally {
    db.close();
  }
  const mounted = { byId, byDigest };
  mountedPackages.set(root, mounted);
  return mounted;
}

export function contentAudioFile(audio: string, directory = process.env.CURVE_N5_CONTENT_DIR): string | null {
  if (!audio.startsWith(`audio/${mountedN5AudioCategory}/`)) return resolve("content", audio);
  const match = mountedPath.exec(audio);
  if (!directory || !match) return null;
  return readMountedPackage(directory).byDigest.get(match[1]) ?? null;
}

export function bindMountedStarterContent(catalog: ContentCatalog, input: unknown, directory: string): ContentCatalog {
  const additional = continuation.parse(input);
  const { byId } = readMountedPackage(directory);
  const originals = new Map(catalog.materials.map((material) => [material.id, material]));
  function matchAudio(id: string, text: string, reading: string, word = false) {
    const binding = byId.get(id);
    if (binding?.asset.text !== text || (word ? binding?.asset.reading.replace(/。$/u, "") : binding?.asset.reading) !== reading) {
      throw new Error(`录音和课文不匹配 ${id}`);
    }
    return `audio/${mountedN5AudioCategory}/${binding.recording.sha256}.mp3`;
  }
  const materials = additional.materials.map(({ audioMaterialId, ...material }) => {
    const original = originals.get(audioMaterialId);
    if (original?.audio && original.review.status === "approved" && original.text === material.text && original.reading === material.reading) {
      return { ...material, audio: original.audio };
    }
    return { ...material, audio: matchAudio(audioMaterialId, material.text, material.reading.replace(/[「」]/gu, "")) };
  });
  const wordKey = (form: string, reading: string) => JSON.stringify([form, reading]);
  const newTargets = new Map<string, string[]>();
  for (const item of additional.knowledgePoints) {
    if (item.type !== "word") continue;
    const key = wordKey(item.form, item.reading);
    newTargets.set(key, [...(newTargets.get(key) ?? []), item.id]);
  }
  const vocabularyAudio = catalog.vocabularyAudio.map((entry) => ({ ...entry,
    items: [...new Set([...entry.items, ...(newTargets.get(wordKey(entry.form, entry.reading)) ?? [])])],
  }));
  vocabularyAudio.push(...additional.vocabularyAudio.map(({ audioMaterialId, ...entry }) => ({ ...entry,
    audio: matchAudio(audioMaterialId, entry.form, entry.reading, true),
  })));
  return { ...catalog, vocabularyAudio,
    knowledgePoints: [...catalog.knowledgePoints, ...additional.knowledgePoints],
    explanations: [...catalog.explanations, ...additional.explanations],
    materials: [...catalog.materials, ...materials], starterLessons: [...catalog.starterLessons, ...additional.starterLessons],
  };
}
