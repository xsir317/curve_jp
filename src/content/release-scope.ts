import type { ContentCatalog } from "./load.ts";

// The first release exposed these filenames. They now serve the approved audio
// and remain the public allowlist when the trial catalog is disabled.
const legacySingleAudioFiles = new Set(Array.from(
  "あいうえおかがきぎくぐけげこごさざしじすずせぜそぞただちぢつづてでとどなにぬねのはばぱひびぴふぶぷへべぺほぼぽまみむめもやゆよらりるれろわをん",
  (kana) => `u${kana.codePointAt(0)!.toString(16)}.mp3`,
));

export type ContentScope = "published" | "trial";

export function resolveContentScope(value = process.env.CURVE_CONTENT_SCOPE): ContentScope {
  return value === "trial" ? "trial" : "published";
}

export function trialContentEnabled(): boolean {
  return resolveContentScope() === "trial";
}

export function studyContentForScope(catalog: ContentCatalog, scope: ContentScope): ContentCatalog {
  if (scope === "trial") return catalog;
  return { ...catalog, kanaParticleNotes: [], kanaConcepts: [], starterLessons: [], starterConcepts: [] };
}

export function isLegacyKanaAudioFilename(file: string): boolean {
  return legacySingleAudioFiles.has(file) || /^kd\.(?:gemination|vowel_length)\.0[1-5]\.[12]\.mp3$/u.test(file);
}

export function unversionedKanaAudioPath(path: string): string {
  return path.replace(/^(\/?audio\/kana\/(?:cosyvoice-)?u[0-9a-f]{4,6})-r[1-9]\d*\.mp3$/u, "$1.mp3");
}

export function legacyKanaAudioPath(path: string): string {
  return unversionedKanaAudioPath(path).replace(/^(\/?audio\/kana\/)cosyvoice-/u, "$1");
}

export function releasedKanaAudioPath(path: string, scope = resolveContentScope()): string {
  return scope === "trial" ? path : legacyKanaAudioPath(path);
}
