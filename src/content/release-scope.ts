// The first online release included these 71 hiragana recordings and 20
// separate recordings for length and gemination pairs.
const legacySingleAudioFiles = new Set(Array.from(
  "あいうえおかがきぎくぐけげこごさざしじすずせぜそぞただちぢつづてでとどなにぬねのはばぱひびぴふぶぷへべぺほぼぽまみむめもやゆよらりるれろわをん",
  (kana) => `u${kana.codePointAt(0)!.toString(16)}.mp3`,
));

export function trialContentEnabled(): boolean {
  const scope = process.env.CURVE_CONTENT_SCOPE;
  return scope === undefined || scope === "trial";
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

export function releasedKanaAudioPath(path: string): string {
  return trialContentEnabled() ? path : legacyKanaAudioPath(path);
}
