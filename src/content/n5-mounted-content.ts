import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { ExplanationSchema, KnowledgePointSchema, MaterialSchema, StarterLessonSchema } from "../domain/content.ts";
import { NonBlankText } from "../domain/fields.ts";
import type { ContentCatalog } from "./load.ts";
import { verifyN5AudioPackage } from "./n5-audio-package.ts";

const sqlBinding = z.object({
  asset: z.object({ id: NonBlankText, number: NonBlankText, text: NonBlankText, reading: NonBlankText }),
  recording: z.object({ path: z.string(), sha256: z.string().regex(/^[a-f0-9]{64}$/u) }),
  targets: z.array(z.object({ kind: NonBlankText, id: NonBlankText, version: NonBlankText })),
  review: z.object({ status: z.literal("approved") }),
});
const continuation = z.strictObject({
  knowledgePoints: z.array(KnowledgePointSchema),
  explanations: z.array(ExplanationSchema).default([]),
  grammarReferences: z.array(z.strictObject({
    itemId: NonBlankText, referenceIds: z.array(NonBlankText).min(1),
  })).default([]),
  materials: z.array(MaterialSchema.omit({ audio: true }).extend({ audioMaterialId: NonBlankText })),
  starterLessons: z.array(StarterLessonSchema),
  vocabularyAudio: z.array(z.strictObject({
    form: NonBlankText, reading: NonBlankText, items: z.array(NonBlankText).min(1), audioMaterialId: NonBlankText,
  })).default([]),
});

type Binding = z.output<typeof sqlBinding>;
type MountedPackage = { manifest: ReturnType<typeof verifyN5AudioPackage>; byId: Map<string, Binding>; byDigest: Map<string, string> };
// Next can load instrumentation and route modules separately in the same Node process.
const runtime = globalThis as typeof globalThis & { curveMountedN5Packages?: Map<string, MountedPackage> };
const mountedPackages = runtime.curveMountedN5Packages ??= new Map();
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
  const mounted = { manifest, byId, byDigest };
  mountedPackages.set(root, mounted);
  return mounted;
}

export type N5ReviewedTextKind = "concept" | "grammar" | "kanji" | "material" | "quantity" | "starter" | "vocabulary";

export function mountedN5Manifest(directory: string) {
  return readMountedPackage(directory).manifest;
}

export function readMountedN5Text(directory: string, kind: N5ReviewedTextKind) {
  const { manifest } = readMountedPackage(directory);
  const db = new DatabaseSync(join(directory, manifest.database.file), { readOnly: true });
  try {
    const rows = db.prepare(`SELECT id, version, payload FROM reviewed_content_records
      WHERE batch_id = ? AND batch_version = ? AND kind = ? ORDER BY id`).all(manifest.textBatch.id, manifest.textBatch.version, kind);
    return new Map(rows.map(({ id, version, payload }) =>
      [String(id), { version: String(version), payload: JSON.parse(String(payload)) as unknown }]));
  } finally {
    db.close();
  }
}

export type MountedN5Audio = Pick<Binding, "asset" | "targets"> & { audio: string; audioSha256: string };

export function readMountedN5Audio(directory: string): Map<string, MountedN5Audio> {
  const { byId } = readMountedPackage(directory);
  return new Map([...byId].map(([id, { asset, targets, recording }]) =>
    [id, { asset, targets, audio: `audio/${mountedN5AudioCategory}/${recording.sha256}.mp3`, audioSha256: recording.sha256 }]));
}

export function readMountedN5Materials(directory: string) {
  const { byId } = readMountedPackage(directory);
  const rows = readMountedN5Text(directory, "material");
  return new Map([...rows].flatMap(([id, { version, payload }]) => {
    const binding = byId.get(id);
    if (!binding?.targets.some((target) => target.kind === "material" && target.id === id && target.version === version)) return [];
    return [[id, { payload, asset: binding.asset, audio: `audio/${mountedN5AudioCategory}/${binding.recording.sha256}.mp3`,
      audioSha256: binding.recording.sha256 }] as const];
  }));
}

export function contentAudioFile(audio: string, directory = process.env.CURVE_N5_CONTENT_DIR): string | null {
  if (!audio.startsWith(`audio/${mountedN5AudioCategory}/`)) return resolve("content", audio);
  const match = mountedPath.exec(audio);
  if (!directory || !match) return null;
  return readMountedPackage(directory).byDigest.get(match[1]) ?? null;
}

export function retainedContentAudioFile(audio: string, directory = process.env.CURVE_N5_CONTENT_DIR,
  history = process.env.CURVE_N5_HISTORY_DIR): string | null {
  const current = contentAudioFile(audio, directory);
  const match = mountedPath.exec(audio);
  if (current || !match || !history) return current;
  const [, digest] = match;
  for (const entry of readdirSync(history, { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^n5-[a-z0-9][a-z0-9.-]*$/u.test(entry.name)) continue;
    const version = join(history, entry.name);
    if (existsSync(join(version, "audio", digest + ".mp3"))) {
      return readMountedPackage(version).byDigest.get(digest) ?? null;
    }
  }
  return null;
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
  const referenceIds = new Set(catalog.grammarSkeleton.map(({ id }) => id));
  const newGrammar = new Set(additional.knowledgePoints.filter(({ type }) => type === "grammar").map(({ id }) => id));
  const samples = new Map<string, Set<string>>();
  for (const { itemId, referenceIds: references } of additional.grammarReferences) {
    if (!newGrammar.has(itemId) || references.some((id) => !referenceIds.has(id))) throw new Error(`续编语法引用无效 ${itemId}`);
    for (const reference of references) {
      const mapped = samples.get(reference) ?? new Set<string>();
      mapped.add(itemId);
      samples.set(reference, mapped);
    }
  }
  const grammarSkeleton = catalog.grammarSkeleton.map((reference) => {
    const added = samples.get(reference.id);
    return added ? { ...reference, sample_ids: [...new Set([...reference.sample_ids, ...added])] } : reference;
  });
  return { ...catalog, vocabularyAudio, grammarSkeleton,
    knowledgePoints: [...catalog.knowledgePoints, ...additional.knowledgePoints],
    explanations: [...catalog.explanations, ...additional.explanations],
    materials: [...catalog.materials, ...materials], starterLessons: [...catalog.starterLessons, ...additional.starterLessons],
  };
}
