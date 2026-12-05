import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { tableRows } from "./build-n4-audio-plan.ts";

export const n3SourcePaths = {
  lessons: "content/n3/lessons.md",
  questions: "content/n3/questions.md",
  vocabulary: "docs/content-staging/n3/draft/vocabulary.md",
  grammar: "docs/content-staging/n3/draft/grammar.md",
  contrasts: "docs/content-staging/n3/draft/contrasts.md",
  scenes: "docs/content-staging/n3/draft/scenes.md",
} as const;

const n3Staging = "docs/content-staging/n3";
const expansion = `${n3Staging}/draft/expansion`;
const additionalWordPaths = [
  ...Array.from({ length: 8 }, (_, index) => `${expansion}/0${index + 1}-m0${index + 1}.md`),
  `${expansion}/09-m01.md`, `${expansion}/10-m03.md`, `${expansion}/11-m07.md`, `${expansion}/12-m08.md`,
  ...Array.from({ length: 16 }, (_, index) => `${expansion}/full/${index + 13}-vocabulary.md`),
];
const kanjiPaths = Array.from({ length: 5 }, (_, index) => `${expansion}/full/kanji-0${index + 1}.md`);
const vocabularyIndexPath = `${n3Staging}/vocabulary.md`;
const kanjiIndexPath = `${n3Staging}/kanji.md`;
const n5KanjiPath = "docs/content-staging/n5/full/kanji.json";

export type N3Sources = Record<keyof typeof n3SourcePaths, string>;
export type N3TextExample = { text: string; reading: string; meaning: string; role?: string };
export type N3Importance = "high" | "normal" | "low";
type N3Review = { source: string; line: number; firstRound?: string; reviewLine?: number };
type SourceEntry = { owner: string; title: string; examples: N3TextExample[]; source: N3Review };
export type N3Word = SourceEntry & {
  reading: string; pos: string; meaning: string; collocation: string;
  questionSourceId?: string;
  importance: N3Importance; zhTrap?: string; zhRelation: "同形近义" | "同形异义" | "同形同义" | "无对应";
};
export type N3Grammar = SourceEntry & {
  explanation: string; importance: N3Importance;
};
export type N3Narrative = SourceEntry & {
  explanation: string; grammarOwners: string[]; targetWords: { form: string; reading: string }[];
};
export type N3Kanji = {
  glyph: string;
  reading: string;
  kind: "on" | "kun" | "contextual";
  example: { form: string; reading: string; source: string };
  n5PointId?: string;
  note?: string;
  source: N3Review;
};
export type N3FullSources = N3Sources & {
  additionalWords: N3Word[];
  kanji: N3Kanji[];
  sourcePaths: string[];
};

export function readN3Sources(root = process.cwd()): N3Sources {
  const read = (source: string) => readFileSync(resolve(root, source), "utf8");
  return {
    lessons: read(n3SourcePaths.lessons), questions: read(n3SourcePaths.questions),
    vocabulary: read(n3SourcePaths.vocabulary), grammar: read(n3SourcePaths.grammar),
    contrasts: read(n3SourcePaths.contrasts), scenes: read(n3SourcePaths.scenes),
  };
}

export function readFullN3Sources(root = process.cwd()): N3FullSources {
  const read = (source: string) => readFileSync(resolve(root, source), "utf8");
  const base = readN3Sources(root);
  const additionalWords = additionalWordPaths.flatMap((source) => readWords(read(source), source));
  validateVocabulary(read(vocabularyIndexPath), readN3Words(base.vocabulary), additionalWords);
  const n5Kanji = JSON.parse(read(n5KanjiPath)) as { id: string; form: string; reading: string }[];
  const n5Points = new Map(n5Kanji.map((point) => [point.id, point]));
  const kanji = kanjiPaths.flatMap((source) => readKanji(read(source), source, n5Points));
  validateKanji(read(kanjiIndexPath), kanji);
  return {
    ...base,
    additionalWords,
    kanji,
    sourcePaths: [...Object.values(n3SourcePaths), ...additionalWordPaths, ...kanjiPaths, vocabularyIndexPath, kanjiIndexPath, n5KanjiPath],
  };
}

const vocabularyColumns = [
  "来源 ID", "词形", "读音", "词性", "优先级", "义项", "搭配", "日文例句", "假名", "中文", "复核结果", "复核意见",
];
const vocabularyIndexColumns = ["来源 ID", "词形", "读音", "优先级", "语料提示", "样本", "首批", "N5／N4 对照"];
const crossLevelColumns = ["词", "读音", "快照来源", "首轮安排", "理由"];
const kanjiIndexColumns = ["来源字形", "本轮拟教读音", "词卡例词"];
const kanjiColumns = ["来源字形", "拟教读音", "类型", "例词", "整词读音", "例词来源", "N5 读音 ID", "复核状态", "核对提示"];
const kanjiKinds = new Map<string, N3Kanji["kind"]>([["音读", "on"], ["训读", "kun"], ["词中读音", "contextual"]]);
const grammarColumns = [
  "条目", "优先", "接续与拟教用法", "日语例句", "全句假名", "中文", "练习与答案", "复核结果", "复核意见",
];
const roleColumns = ["角色", "日语", "全句假名", "参考译文"];
const sectionColumns = ["段落", "日语", "全句假名", "参考译文"];
const contrastColumns = ["日语原例", "全句假名", "参考译文"];
const contrastReviewColumns = ["组", "例数", "结论", "意见"];
const sceneReviewColumns = ["材料", "正文行数", "题数", "结论", "意见"];
const optional = (field: string) => field === "—" ? "" : field;
const firstRoundStatuses = new Set(["正确", "已修订"]);
const kana = /^[\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u;
const localMakotoSourceId = "66f0a4d12b";
const localMakotoOwner = "n3-local-makoto";
const grammarTitles = new Map([
  ["kenjougo-tokushu-mousu", "謙譲語「申す」"],
  ["reru-rareru-passive", "直接被动（〜れる／〜られる）"],
  ["ba-hodo", "〜ば〜ほど"],
]);
const narrativePatterns = new Map([
  ["ni-tsurete", "「〜につれて」"],
  ["ni-tomonatte", "「〜に伴って」"],
]);

function reviewedRow(source: string, line: number, firstRound: string): N3Review {
  if (!firstRoundStatuses.has(firstRound)) {
    throw new Error(`${source} 第 ${line} 行的首轮复核结果「${firstRound}」不允许导入。`);
  }
  return { source, line, firstRound };
}

function importance(value: string): N3Importance {
  const tag = value.split("・")[0];
  if (tag === "重点" || tag === "高") return "high";
  if (tag === "低" || tag === "识别") return "low";
  if (tag === "常规" || tag === "复用") return "normal";
  throw new Error(`未知的 N3 优先级「${value}」。`);
}

function requireExample(text: string, reading: string, meaning: string, owner: string, role?: string): N3TextExample {
  if (![text, reading, meaning].every(optional) || /\p{Script=Han}/u.test(reading)) {
    throw new Error(`${owner} 的例句、假名或译文不符。`);
  }
  return role && !/^\d+$/u.test(role) ? { text, reading, meaning, role } : { text, reading, meaning };
}

export function readN3Words(markdown: string): N3Word[] {
  return readWords(markdown, n3SourcePaths.vocabulary);
}

function vocabularyOwner(sourceId: string, title: string): string | undefined {
  const id = sourceId.match(/`([0-9a-f]{10})`/u)?.[1];
  if (id === localMakotoSourceId || sourceId.endsWith("（本地增补）")) {
    // Keep the existing course, card and point identifiers while giving exercises a source ID.
    return sourceId === `\`${localMakotoSourceId}\`（本地增补）` && title === "誠に" ? localMakotoOwner : undefined;
  }
  return id;
}

function readWords(markdown: string, source: string): N3Word[] {
  return tableRows(markdown, vocabularyColumns).map(({ cells, line }) => {
    const [sourceId, title, reading, pos, priority, originalMeaning, collocation, text, exampleReading, zh, status] = cells;
    const owner = vocabularyOwner(sourceId, title);
    if (!owner || !title || !kana.test(reading) || !pos || !originalMeaning) {
      throw new Error(`${source} 第 ${line} 行的词形、读音或来源编号不符。`);
    }
    const reminder = /^(.*?)\s+\*\*母语提醒（(同形近义|同形异义)）\*\*\s+(.+)$/u.exec(originalMeaning);
    const meaning = reminder?.[1] ?? originalMeaning;
    if (meaning.includes("**母语提醒") || !meaning) throw new Error(`${title} 的母语提醒格式不符。`);
    const zhRelation = reminder?.[2] === "同形近义" ? "同形近义" : reminder ? "同形异义" :
      title === meaning && /\p{Script=Han}/u.test(title) ? "同形同义" : "无对应";
    const examples = [text, exampleReading, zh].every((value) => !optional(value)) ? [] :
      [requireExample(text, exampleReading, zh, owner)];
    return {
      owner, title, reading, pos, meaning, collocation: optional(collocation), importance: importance(priority), examples,
      ...(owner === localMakotoOwner ? { questionSourceId: localMakotoSourceId } : {}),
      zhTrap: reminder?.[3], zhRelation, source: reviewedRow(source, line, status),
    };
  });
}

function validateVocabulary(markdown: string, base: N3Word[], additional: N3Word[]): void {
  const indexed = tableRows(markdown, vocabularyIndexColumns);
  const index = new Map<string, { title: string; reading: string; importance: N3Importance }>();
  for (const { cells: [owner, title, reading, priority], line } of indexed) {
    if (!/^[0-9a-f]{10}$/u.test(owner) || owner === localMakotoSourceId || index.has(owner) || !title || !kana.test(reading)) {
      throw new Error(`${vocabularyIndexPath} 第 ${line} 行的来源编号「${owner}」或词形读音不符。`);
    }
    index.set(owner, { title, reading, importance: importance(priority) });
  }
  if (index.size !== 1659) {
    throw new Error(`${vocabularyIndexPath} 应有 1659 个固定来源编号，实际为 ${index.size} 个。`);
  }

  const crossLevel = new Map<string, { title: string; reading: string }>();
  for (const { cells: [title, reading, reference], line } of tableRows(markdown, crossLevelColumns)) {
    const owner = vocabularyOwner(reference, title);
    if (!owner || crossLevel.has(owner) || index.has(owner)) {
      throw new Error(`${vocabularyIndexPath} 第 ${line} 行的跨级词来源编号「${reference}」不符。`);
    }
    crossLevel.set(owner, { title, reading });
  }

  const covered = new Set<string>();
  for (const word of [...base, ...additional]) {
    const { owner, title, reading, importance: priority, source: { source, line } } = word;
    const entry = index.get(owner);
    const crossLevelEntry = source === n3SourcePaths.vocabulary ? crossLevel.get(owner) : undefined;
    const reference = entry ?? crossLevelEntry;
    if (covered.has(owner) || !reference || reference.title !== title || reference.reading !== reading ||
      (entry && entry.importance !== priority)) {
      throw new Error(`${source} 第 ${line} 行的词卡来源编号「${owner}」、词形、读音或优先级与索引不符。`);
    }
    covered.add(owner);
  }

  const missing = [...index.keys(), ...crossLevel.keys()].filter((owner) => !covered.has(owner));
  if (missing.length) throw new Error(`课程缺少 ${vocabularyIndexPath} 中的词卡编号 ${missing.join("、")}。`);
}

function readKanji(
  markdown: string,
  source: string,
  n5Points: Map<string, { form: string; reading: string }>,
): N3Kanji[] {
  return tableRows(markdown, kanjiColumns).map(({ cells, line }) => {
    const [glyph, reading, rawKind, form, wholeReading, exampleSource, n5Reference, status, note] = cells;
    const kind = kanjiKinds.get(rawKind);
    if (!/^\p{Script=Han}$/u.test(glyph) || !kana.test(reading) || !kind || !form.includes(glyph) ||
      !kana.test(wholeReading) || !wholeReading.includes(reading) || !optional(exampleSource)) {
      throw new Error(`${source} 第 ${line} 行的汉字「${glyph}」、类型、读音或例词不符。`);
    }
    const example = { form, reading: wholeReading, source: exampleSource };
    const row: N3Kanji = { glyph, reading, kind, example, source: reviewedRow(source, line, status) };
    if (optional(n5Reference)) {
      const n5PointId = /^`(kr\.[^`]+)`$/u.exec(n5Reference)?.[1];
      const point = n5PointId && n5Points.get(n5PointId);
      if (!point || point.form !== glyph || point.reading !== reading) {
        throw new Error(`${source} 第 ${line} 行的 N5 汉字读音引用「${n5Reference}」不符。`);
      }
      row.n5PointId = n5PointId;
    }
    if (optional(note)) row.note = note;
    return row;
  });
}

function validateKanji(markdown: string, kanji: N3Kanji[]): void {
  const indexed = tableRows(markdown, kanjiIndexColumns);
  const glyphs = new Set(indexed.map(({ cells: [glyph] }) => glyph));
  if (indexed.length !== 387 || glyphs.size !== 387 || [...glyphs].some((glyph) => !/^\p{Script=Han}$/u.test(glyph))) {
    throw new Error(`${kanjiIndexPath} 应有 387 个不同的来源字形。`);
  }

  for (const { glyph, source: { source, line } } of kanji) {
    if (!glyphs.delete(glyph)) throw new Error(`${source} 第 ${line} 行的来源字形「${glyph}」重复或不在索引中。`);
  }
  if (glyphs.size) throw new Error(`课程缺少 ${kanjiIndexPath} 中的字形 ${[...glyphs].join("、")}。`);
}

export function readN3Grammar(markdown: string): N3Grammar[] {
  return tableRows(markdown, grammarColumns).map(({ cells, line }) => {
    const [key, priority, rule, text, reading, meaning, , status] = cells;
    const owner = /^`([a-z][a-z0-9-]+)`$/u.exec(key)?.[1];
    if (!owner || !rule) throw new Error(`N3 语法第 ${line} 行的来源编号或说明不符。`);
    const explanation = rule
      .replace(/^依托 N4 的 `kenjougo`。本行练「申す」，它是/u, "「申す」是")
      .replace(/^N4 (?=直接被动)/u, "")
      .replaceAll("`", "");
    return {
      owner, title: grammarTitles.get(owner) ?? explanation.split("。")[0], importance: importance(priority), explanation,
      examples: [requireExample(text, reading, meaning, owner)], source: reviewedRow(n3SourcePaths.grammar, line, status),
    };
  });
}

export function readN3Narratives(markdown: string, kind: "contrast" | "scene"): N3Narrative[] {
  const lines = markdown.split(/\r?\n/u);
  const headings = lines.flatMap((line, index) => line.startsWith("## ") ? [index] : []);
  const idPattern = kind === "scene" ? /^(N3-M\d{2})\s+(.+)$/u : /^(N3-GC\d{2})\s+(.+)$/u;
  const source = kind === "scene" ? n3SourcePaths.scenes : n3SourcePaths.contrasts;
  const reviewColumns = kind === "scene" ? sceneReviewColumns : contrastReviewColumns;
  const reviews = new Map<string, N3Review>();
  for (const { cells, line } of tableRows(markdown, reviewColumns)) {
    const owner = cells[0];
    if (reviews.has(owner)) throw new Error(`${source} 第 ${line} 行的复核编号「${owner}」重复。`);
    reviews.set(owner, reviewedRow(source, line, cells[cells.length - 2]));
  }
  const narratives = headings.flatMap((start, index) => {
    const heading = idPattern.exec(lines[start].slice(3));
    if (!heading) return [];
    const [, owner, title] = heading;
    const review = reviews.get(owner);
    if (!review) throw new Error(`${source} 第 ${start + 1} 行的「${owner}」没有复核结论。`);
    reviews.delete(owner);
    const content = lines.slice(start, headings[index + 1]).join("\n");
    const intro = kind === "scene" ? /^- \*\*材料\*\*\s+(.+)$/mu.exec(content)?.[1] :
      /^对应 M\d{2}.*$/mu.exec(content)?.[0];
    const metadata = kind === "scene" ? /^- \*\*目标\*\*\s+(.+)$/mu.exec(content)?.[1] : intro;
    const grammarOwners = [...(metadata?.matchAll(/`([a-z][a-z0-9-]+)`/gu) ?? [])].map((entry) => entry[1]);
    const targetWords = kind === "scene"
      ? [...(/^- \*\*焦点词\*\*\s+(.+)$/mu.exec(content)?.[1]?.matchAll(/([^、。]+)（([^）]+)）/gu) ?? [])]
        .map((word) => ({ form: word[1].trim(), reading: word[2] }))
      : [];
    const examples = kind === "contrast"
      ? tableRows(content, contrastColumns).map(({ cells: [text, reading, meaning] }) => requireExample(text, reading, meaning, owner))
      : [...tableRows(content, roleColumns), ...tableRows(content, sectionColumns)].sort((left, right) => left.line - right.line)
        .map(({ cells: [role, text, reading, meaning] }) => requireExample(text, reading, meaning, owner, role));
    if (!intro || !examples.length) throw new Error(`N3 ${owner} 缺少材料说明或例句。`);
    const explanation = intro.replace(/^对应 M\d{2}[^。]*。/u, "")
      .replace(/`[a-z][a-z0-9-]+`(?: 的)?(?=「)/gu, "")
      .replace(/`to-iu-koto-da-summary` 是同一形式的归结义/u, "同一形式也可用来归结含义")
      .replace(/`([a-z][a-z0-9-]+)`/gu, (_, key: string) => {
        const pattern = narrativePatterns.get(key);
        if (!pattern) throw new Error(`N3 ${owner} 的讲解须给出语法键 ${key} 对应的日语表达。`);
        return pattern;
      });
    return [{ owner, title, explanation, grammarOwners, targetWords, examples,
      source: { ...review, line: start + 1, reviewLine: review.line } }];
  });
  if (reviews.size) throw new Error(`${source} 的复核编号「${[...reviews.keys()].join("、")}」找不到对应原文。`);
  return narratives;
}
