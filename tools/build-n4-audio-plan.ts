import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import kuromoji, { type IpadicFeatures, type Tokenizer } from "kuromoji";
import { z } from "zod";
import { contentAudioFile, readMountedN5Audio } from "../src/content/n5-mounted-content.ts";

const draft = "docs/content-staging/n4/draft";
const model = "cosyvoice-v2";
const voice = "loongtomoka_v2";
const accepted = new Set(["正确", "已修订"]);
const kanaOnly = /^[ぁ-ゖー]+$/u;
const readingPattern = /^[ぁ-ゖァ-ヶー\p{P}\s]+$/u;
const katakanaRuns = /[ァ-ヶ][ァ-ヶー]*/gu;
const particleSounds = new Map([["は", "わ"], ["へ", "え"], ["を", "お"]]);
const numerical = /[0-9０-９〇零一二三四五六七八九十百千万億]+(?:年間?|月(?:間|目)?|日(?:間|目)?|時間?|分間?|週間?|歳|才|本|匹|枚|冊|杯|個|階|回|度|名|人|円|点|つ|キロ|グラム|メートル)?|(?:一昨|昨日|今日|今朝|今晩|昨夜|何(?:時|分|人|月|日|曜日)|(?:再来|先々|来|先|今|翌|毎|昨)(?:年度?|朝|晩|夜|月|時|週|日))[ぁ-ゖ]*/gu;
const polyphonic = /図書館|明日|大人|上手|下手|父|母|開[かきくけこい]|空[かきくけこい]|行[かきくけこっ]/gu;

type Kind = "word" | "vocabulary-example" | "grammar-example" | "contrast-example" | "dialogue";
export type N4AudioReference = {
  id: string;
  kind: Kind;
  source: string;
  reading: string;
  zh: string;
  sourceFile: string;
  sourceLine: number;
  rowId: string;
  part?: number;
  role?: string;
};
type TableRow = { cells: string[]; line: number; heading: string };
type DraftText = { vocabulary: string; grammar: string; materials: string };
type Risk = "numeric-or-time" | "known-multi-reading" | "particle" | "lexical-ha-he" | "unverified-pronunciation" |
  "reviewed-pronunciation-reference";

function audioKey(kind: "word" | "sentence", source: string, reading: string) {
  return JSON.stringify([kind, source, reading]);
}

function readReviewedPronunciations() {
  const file = new URL(`../${draft}/audio-pronunciations.json`, import.meta.url);
  const schema = z.array(z.strictObject({
    kind: z.enum(["word", "sentence"]).optional(),
    source: z.string().min(1), reading: z.string().regex(readingPattern), expected: z.string().regex(readingPattern),
  }));
  const rows = schema.parse(JSON.parse(readFileSync(file, "utf8")));
  const reviews = new Map<string, string>();
  for (const { kind = "sentence", source, reading, expected } of rows) {
    const key = audioKey(kind, source, reading);
    if (reviews.has(key)) throw new Error(`实音参照重复「${source}」。`);
    if (reading.length !== expected.length || reading === expected || [...reading].some((char, index) =>
      char !== expected[index] && particleSounds.get(char) !== expected[index])) {
      throw new Error(`实音参照「${source}」只能修改正写中已校对的助词。`);
    }
    reviews.set(key, expected);
  }
  return reviews;
}

export function tableRows(markdown: string, columns: string[]): TableRow[] {
  let heading = "";
  let inTable = false;
  return markdown.split(/\r?\n/u).flatMap((raw, index) => {
    const row = raw.trim();
    if (row.startsWith("## ")) heading = row.slice(3);
    if (!row.startsWith("|") || !row.endsWith("|")) {
      inTable = false;
      return [];
    }
    const cells = row.slice(1, -1).split("|").map((cell) => cell.trim());
    if (cells.length === columns.length && cells.every((cell, position) => cell === columns[position])) {
      inTable = true;
      return [];
    }
    if (!inTable || cells.every((cell) => /^:?-{3,}:?$/u.test(cell))) return [];
    if (cells.length !== columns.length) throw new Error(`第 ${index + 1} 行的表格列数不符。`);
    return [{ cells, line: index + 1, heading }];
  });
}

function requireReviewed(id: string, status: string) {
  if (!accepted.has(status)) throw new Error(`${id} 的复核结论为「${status}」，尚不能配音。`);
}

function referenceId(rowId: string, kind: Kind, part?: number) {
  return `n4.${rowId.toLowerCase()}.${kind}${part === undefined ? "" : `.${part}`}`;
}

function splitExamples(row: Omit<N4AudioReference, "id" | "part">): N4AudioReference[] {
  const originals = row.source.split("／").map((part) => part.trim());
  const readings = row.reading.split("／").map((part) => part.trim());
  const translations = row.zh.split("／").map((part) => part.trim());
  if (originals.length !== readings.length) throw new Error(`${row.rowId} 原文和假名段数不一致。`);
  return originals.map((source, position) => {
    const part = position + 1;
    return { ...row, id: referenceId(row.rowId, row.kind, part), part, source, reading: readings[position],
      zh: translations.length === originals.length ? translations[position] : row.zh };
  });
}

export function readN4AudioReferences(markdown: DraftText): N4AudioReference[] {
  const vocabulary = tableRows(markdown.vocabulary, ["编号", "词形", "读音", "词性", "本次义项", "搭配", "例句", "全句假名", "中文", "结论", "复核意见"])
    .flatMap(({ cells: [rowId, source, reading, , meaning, , example, exampleReading, translation, status], line }) => {
      requireReviewed(rowId, status);
      const location = { rowId, sourceFile: `${draft}/vocabulary.md`, sourceLine: line };
      return [{ ...location, id: referenceId(rowId, "word"), kind: "word" as const, source, reading, zh: meaning },
        ...splitExamples({ ...location, kind: "vocabulary-example", source: example, reading: exampleReading, zh: translation })];
    });
  const grammar = tableRows(markdown.grammar, ["编号", "接续与理解", "日语", "全句假名", "中文", "练习及答案", "结论", "复核意见"])
    .flatMap(({ cells: [rowId, , source, reading, zh, , status], line }) => {
      requireReviewed(rowId, status);
      return splitExamples({ rowId, kind: "grammar-example", source, reading, zh, sourceFile: `${draft}/grammar.md`, sourceLine: line });
    });
  // The contrast table was reviewed as a group. Its approved scope is N4-GC01 through N4-GC08.
  const contrasts = tableRows(markdown.grammar, ["编号", "日语", "全句假名", "参考译文与核对点"])
    .flatMap(({ cells: [rowId, source, reading, zh], line }) => {
      if (!/^N4-GC0[1-8]$/u.test(rowId)) throw new Error(`${rowId} 不在已复核的易混对照范围。`);
      return splitExamples({ rowId, kind: "contrast-example", source, reading, zh, sourceFile: `${draft}/grammar.md`, sourceLine: line });
    });

  const approvedScenes = new Set<string>();
  for (const { cells: [id, status] } of tableRows(markdown.materials, ["场景", "结论", "句次、题次及复核意见"])) {
    requireReviewed(id, status);
    if (approvedScenes.has(id)) throw new Error(`${id} 的场景复核记录重复。`);
    approvedScenes.add(id);
  }
  const turns = new Map<string, number>();
  const dialogues = tableRows(markdown.materials, ["角色", "日语", "全句假名", "参考译文"])
    .map(({ cells: [role, source, reading, zh], heading, line }): N4AudioReference => {
      const rowId = heading.match(/^N4-M\d\d(?=[\s　])/u)?.[0];
      if (!rowId || !approvedScenes.has(rowId)) throw new Error(`${rowId ?? heading} 缺少对应的场景复核结论。`);
      const part = (turns.get(rowId) ?? 0) + 1;
      turns.set(rowId, part);
      return { id: referenceId(rowId, "dialogue", part), kind: "dialogue", source, reading, zh, rowId, part, role,
        sourceFile: `${draft}/materials.md`, sourceLine: line };
    });
  if ([...approvedScenes].some((id) => !turns.has(id))) throw new Error("有已复核的场景缺少听读台词。");
  if (![vocabulary, grammar, contrasts, dialogues].every((rows) => rows.length)) throw new Error("无法读取完整的 N4 已复核配音范围。");
  return [...vocabulary, ...grammar, ...contrasts, ...dialogues];
}

function toHiragana(value: string) {
  return value.replace(/[ァ-ヶ]/gu, (letter) => String.fromCharCode(letter.charCodeAt(0) - 0x60));
}

function kana(value: string) {
  return toHiragana(value.normalize("NFKC").replace(/[\p{P}\s]/gu, ""));
}

function tokenSpelling(token: IpadicFeatures) {
  const surfaceKana = kana(token.surface_form);
  return !surfaceKana || kanaOnly.test(surfaceKana) ? surfaceKana : kana(token.reading ?? "");
}

function preserveKatakana(source: string, reading: string) {
  const spans = [...source.matchAll(katakanaRuns)].map(([text]) => ({ text, sound: toHiragana(text), start: -1 }));
  if (!spans.length) return reading;
  const sound = toHiragana(reading);
  let end = 0;
  for (const span of spans) {
    span.start = sound.indexOf(span.sound, end);
    if (span.start < 0) return null;
    end = span.start + span.sound.length;
  }

  // A span is safe to restore only where the earliest and latest ordered matches agree.
  let result = reading;
  let boundary = sound.length;
  for (const span of spans.reverse()) {
    const latest = sound.lastIndexOf(span.sound, boundary - span.sound.length);
    if (latest !== span.start) return null;
    result = result.slice(0, latest) + span.text + result.slice(latest + span.sound.length);
    boundary = latest;
  }
  return result;
}

let tokenizer: Promise<Tokenizer<IpadicFeatures>> | undefined;
function getTokenizer() {
  return tokenizer ??= new Promise<Tokenizer<IpadicFeatures>>((resolveTokenizer, reject) => {
    const dicPath = fileURLToPath(new URL("./dict/", import.meta.resolve("kuromoji/package.json")));
    kuromoji.builder({ dicPath }).build((error, result) => error ? reject(error) : resolveTokenizer(result));
  });
}

function matches(pattern: RegExp, text: string) {
  return [...text.matchAll(pattern)].map(({ 0: value, index }) => [index, index + value.length]);
}

function applySpokenParticles(reading: string, spellings: string[], pronunciations: string[]) {
  const rewritten = new Map<number, string>();
  let offset = 0;
  for (const [position, spelling] of spellings.entries()) {
    const pronunciation = pronunciations[position];
    for (const [index, letter] of [...spelling].entries()) {
      if (pronunciation[index] !== letter) rewritten.set(offset + index, pronunciation[index]);
    }
    offset += spelling.length;
  }
  let kanaIndex = 0;
  return [...reading].map((letter) => kanaOnly.test(kana(letter)) ? rewritten.get(kanaIndex++) ?? letter : letter).join("");
}

function pronunciationPlan(reference: N4AudioReference, segment: (line: string) => IpadicFeatures[]) {
  const { kind, source, reading } = reference;
  const cleanSource = source.normalize("NFKC");
  const numericSpans = matches(numerical, cleanSource);
  const polyphonicSpans = matches(polyphonic, cleanSource);
  const riskFlags: Risk[] = [];
  if (numericSpans.length) riskFlags.push("numeric-or-time");
  if (polyphonicSpans.length) riskFlags.push("known-multi-reading");
  const intents = [...numericSpans, ...polyphonicSpans];
  if (kind === "word") {
    if (/[はへ]/u.test(reading)) riskFlags.push("lexical-ha-he");
    const hasKatakana = /[ァ-ヶ]/u.test(cleanSource);
    const canUseKanji = !intents.length && /\p{Script=Han}/u.test(cleanSource);
    const writtenKana = kana(reading);
    const keepWritten = (hasKatakana || canUseKanji) &&
      (kana(cleanSource) === writtenKana || segment(cleanSource).map(tokenSpelling).join("") === writtenKana);
    const text = keepWritten ? source : preserveKatakana(cleanSource, reading);
    if (text === null) riskFlags.push("unverified-pronunciation");
    return { text: text ?? source, method: text === null || (keepWritten && !hasKatakana) ? "written" : "isolated-kana",
      expected: text === null ? null : reading, readingNeedsReview: text === null, riskFlags,
      sensitive: text === null || intents.length > 0 };
  }

  let offset = 0;
  const segments = segment(cleanSource).map((token) => {
    const surface = token.surface_form;
    const from = offset;
    offset += surface.length;
    const spelling = tokenSpelling(token);
    let spoken = spelling;
    if (token.pos === "助詞") spoken = particleSounds.get(surface) ?? spelling;
    else if (surface === "では" && token.pos === "接続詞" && kana(token.pronunciation ?? "") === "でわ") spoken = "でわ";
    return { surface, spelling, spoken, forceReading: intents.some(([start, end]) => start < offset && end > from) };
  });
  const writtenKana = kana(reading);
  const aligned = segments.map(({ surface }) => surface).join("") === cleanSource &&
    segments.map(({ spelling }) => spelling).join("") === writtenKana;
  let text: string | null = source;
  let method = "written";
  if (!aligned) {
    text = preserveKatakana(cleanSource, reading);
    method = "approved-kana-fallback";
  } else if (intents.length) {
    const mixed = segments.map(({ surface, spelling, forceReading }) =>
      forceReading && kanaOnly.test(spelling) ? preserveKatakana(surface, spelling) : surface);
    text = mixed.includes(null) ? null : mixed.join("");
    method = "mixed-approved-kana";
  }
  const readingNeedsReview = text === null || (!aligned && /[はへを]/u.test(cleanSource));
  const expected = readingNeedsReview ? null : aligned
    ? applySpokenParticles(reading, segments.map(({ spelling }) => spelling), segments.map(({ spoken }) => spoken))
    : reading;
  if (expected !== null && kana(expected) !== writtenKana) riskFlags.push("particle");
  if (/[はへ]/u.test(expected ?? reading)) riskFlags.push("lexical-ha-he");
  if (readingNeedsReview) riskFlags.push("unverified-pronunciation");
  return { text: text ?? source, method: text === null ? "written" : method, expected, readingNeedsReview, riskFlags,
    sensitive: readingNeedsReview || intents.length > 0 };
}

const n5Reuse = new Map([
  [referenceId("V183", "word"), { id: "w.n5.full.310be8ea3af4e2ec", target: "w.くれる.1", number: "654", sha256: "8350224bb94ec94f11d1a46b324824fde2f98d734b67fac2965f757d17f91d27" }],
  [referenceId("V582", "word"), { id: "w.n5.full.b66a96c289d4b065", target: "w.もらう.1", number: "646", sha256: "a53a2a91065524718493462e6257e686820836f271c52c426fa9dfe2f9add623" }],
  [referenceId("V181", "vocabulary-example", 1), { id: "s.n5.full.w.305", target: "w.白い.1", number: "283", sha256: "a9196c9f2a7febcbe866c378bfe2a23ee4071f49d3c986b44ee2b42051ab3ac5" }],
  [referenceId("V314", "vocabulary-example", 1), { id: "s.n5.full.w.120", target: "w.おなか.1", number: "110", sha256: "d36fa86186086f977328ae11fe20e549d46d45854fe5a21fb1a5e6b9e4746cb7" }],
]);

function reusableN5Audio(directory: string) {
  const candidates = readMountedN5Audio(directory);
  return (references: N4AudioReference[]) => {
    const candidate = references.map(({ id }) => n5Reuse.get(id)).find((entry) => entry !== undefined);
    if (!candidate) return undefined;
    const mounted = candidates.get(candidate.id);
    const [{ source, reading, kind }] = references;
    // The N5 generator ended isolated words with a full stop. Preserve exact matching for full sentences.
    const compare = (value: string) => kind === "word" ? value.replace(/。$/u, "") : value;
    const { id, number, sha256, target } = candidate;
    if (!mounted || mounted.asset.number !== number || mounted.audioSha256 !== sha256 ||
        compare(mounted.asset.text) !== compare(source) || compare(mounted.asset.reading) !== compare(reading) ||
        !mounted.targets.some(({ kind, id }) => kind === "vocabulary" && id === target)) {
      throw new Error(`N5 #${candidate.number} 与已核对的原文、注音或录音指纹不一致。`);
    }
    const path = contentAudioFile(mounted.audio, directory);
    if (!path) throw new Error(`找不到 N5 #${candidate.number} 已审录音。`);
    return { id, number, sha256, path: relative(process.cwd(), path).replaceAll("\\", "/") };
  };
}

export async function buildN4AudioPlan(references: N4AudioReference[], reuseN5?: string) {
  const seen = new Set<string>();
  const assets = new Map<string, N4AudioReference[]>();
  for (const reference of references) {
    const { id, kind, source, reading, zh } = reference;
    if (seen.has(id)) throw new Error(`配音引用编号重复 ${id}。`);
    if (!source || !zh || !readingPattern.test(reading) || !kanaOnly.test(kana(reading)) || /[<>]/u.test(source)) {
      throw new Error(`${id} 的原文、假名或译文无效。`);
    }
    seen.add(id);
    const key = audioKey(kind === "word" ? "word" : "sentence", source, reading);
    const group = assets.get(key) ?? [];
    group.push(reference);
    assets.set(key, group);
  }
  const segmenter = await getTokenizer();
  const reviewedPronunciations = readReviewedPronunciations();
  const reuse = reuseN5 ? reusableN5Audio(reuseN5) : undefined;
  let reused = 0;
  const entries = [...assets].map(([key, uses], position) => {
    const first = uses[0];
    const kind = first.kind === "word" ? "word" : "sentence";
    const id = `n4.${kind}.${createHash("sha256").update(key).digest("hex").slice(0, 20)}`;
    const number = position + 1;
    const original = String(number).padStart(4, "0");
    const reusedFrom = reuse?.(uses);
    if (reusedFrom) reused++;
    const pronunciation = pronunciationPlan(first, (line) => segmenter.tokenize(line));
    const reviewedExpected = reviewedPronunciations.get(key);
    const riskFlags: Risk[] = reviewedExpected === undefined ? pronunciation.riskFlags : [
      ...pronunciation.riskFlags.filter((flag) => flag !== "unverified-pronunciation"), "reviewed-pronunciation-reference",
    ];
    return { id, number, original, source: first.source, reading: first.reading, zh: first.zh,
      audio: `audio/${original}.mp3`, ...pronunciation, riskFlags,
      ...(reviewedExpected !== undefined && { expected: reviewedExpected, readingNeedsReview: false, sensitive: true }),
      ...(reusedFrom && { reusedFrom, method: "human-approved" }),
      ids: uses.map(({ id }) => ({ id, number: original })),
      references: uses.map(({ source: _source, reading: _reading, ...reference }) => reference) };
  });
  return { model, voice, scope: { references: references.length, recordings: entries.length, reused, synthesis: entries.length - reused }, entries };
}

async function main() {
  const { values } = parseArgs({ options: { output: { type: "string" }, "reuse-n5": { type: "string" } } });
  if (!values.output) throw new Error("请用 --output 指定锁定的配音清单文件。可用 --reuse-n5 指定已核验的 N5 r7 教学包。");
  const references = readN4AudioReferences({
    vocabulary: readFileSync(`${draft}/vocabulary.md`, "utf8"), grammar: readFileSync(`${draft}/grammar.md`, "utf8"),
    materials: readFileSync(`${draft}/materials.md`, "utf8"),
  });
  const plan = await buildN4AudioPlan(references, values["reuse-n5"]);
  const encoded = JSON.stringify(plan, null, 2) + "\n";
  if (existsSync(values.output)) {
    if (readFileSync(values.output, "utf8") !== encoded) throw new Error("指定文件已有内容不同的配音清单，请为新批次指定新路径。");
  } else {
    mkdirSync(dirname(values.output), { recursive: true });
    writeFileSync(values.output, encoded, { flag: "wx" });
  }
  console.log(JSON.stringify({ output: values.output, model: plan.model, voice: plan.voice, ...plan.scope,
    unverifiedPronunciations: plan.entries.filter(({ readingNeedsReview }) => readingNeedsReview).length,
    reviewedPronunciations: plan.entries.filter(({ riskFlags }) => riskFlags.includes("reviewed-pronunciation-reference")).length }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
