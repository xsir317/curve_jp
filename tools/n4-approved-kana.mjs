import { createHash } from "node:crypto";
import { readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { looksLikeMp3 } from "./build-sentence-audio-review.mjs";

const singleKana = /^[ぁ-ゖァ-ヶ]$/u;

function hiragana(value) {
  const kana = value?.normalize("NFC").trim();
  if (!kana || !singleKana.test(kana)) return null;
  return kana.replace(/[ァ-ヶ]/u, (character) => String.fromCharCode(character.charCodeAt(0) - 0x60));
}

function readSource(root, path) {
  let file;
  try {
    file = realpathSync(resolve(root, path));
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
  const location = relative(root, file);
  if (!location || isAbsolute(location) || location === ".." || location.startsWith(`..${sep}`) || !statSync(file).isFile()) {
    throw new Error(`五十音素材路径无效 ${path}`);
  }
  return readFileSync(file);
}

/** @param {string} root @param {{ id: string, source: string, reading: string, expected?: string | null }} row */
export function findApprovedKanaRecording(root, row) {
  const sound = hiragana(row.reading);
  if (!row.id.startsWith("n4.word.") || !/^\p{Unified_Ideograph}$/u.test(row.source) || !sound || sound !== hiragana(row.expected)) return null;
  const base = realpathSync(root);
  const manifest = readSource(base, "content/kana.json");
  if (!manifest) return null;
  const id = `k.${sound}`;
  // The application publishes this reviewed kana table and its linked audio together.
  const entry = JSON.parse(manifest.toString("utf8")).find((item) => item.type === "kana" && item.id === id && item.form === sound);
  if (!/^audio\/kana\/[a-z0-9][a-z0-9-]*\.mp3$/u.test(entry?.audio ?? "")) return null;
  const path = `content/${entry.audio}`;
  const bytes = readSource(base, path);
  if (!bytes || !looksLikeMp3(bytes)) return null;
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  return { reusedFrom: { kind: "kana", id, sha256, path }, bytes };
}

/** @param {string} root @param {{ id: string, source: string, reading: string, expected?: string | null, reusedFrom?: {kind?: string, id: string, path: string, sha256: string} }} row */
export function verifyApprovedKanaRecording(root, row) {
  if (row.reusedFrom?.kind !== "kana") return false;
  const approved = findApprovedKanaRecording(root, row)?.reusedFrom;
  return Boolean(approved && approved.id === row.reusedFrom.id && approved.path === row.reusedFrom.path &&
    approved.sha256 === row.reusedFrom.sha256);
}
