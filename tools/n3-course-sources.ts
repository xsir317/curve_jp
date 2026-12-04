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

export type N3Sources = Record<keyof typeof n3SourcePaths, string>;
export type N3TextExample = { text: string; reading: string; meaning: string; role?: string };
export type N3Importance = "high" | "normal" | "low";
type N3Review = { source: string; line: number; firstRound?: string };
type SourceEntry = { owner: string; title: string; examples: N3TextExample[]; source: N3Review };
export type N3Word = SourceEntry & {
  reading: string; pos: string; meaning: string; collocation: string;
  importance: N3Importance; zhTrap?: string; zhRelation: "同形近义" | "同形异义" | "同形同义" | "无对应";
};
export type N3Grammar = SourceEntry & {
  explanation: string; importance: N3Importance;
};
export type N3Narrative = SourceEntry & {
  explanation: string; grammarOwners: string[]; targetWords: { form: string; reading: string }[];
};

export function readN3Sources(root = process.cwd()): N3Sources {
  const read = (source: string) => readFileSync(resolve(root, source), "utf8");
  return {
    lessons: read(n3SourcePaths.lessons), questions: read(n3SourcePaths.questions),
    vocabulary: read(n3SourcePaths.vocabulary), grammar: read(n3SourcePaths.grammar),
    contrasts: read(n3SourcePaths.contrasts), scenes: read(n3SourcePaths.scenes),
  };
}

const vocabularyColumns = [
  "来源 ID", "词形", "读音", "词性", "优先级", "义项", "搭配", "日文例句", "假名", "中文", "复核结果", "复核意见",
];
const grammarColumns = [
  "条目", "优先", "接续与拟教用法", "日语例句", "全句假名", "中文", "练习与答案", "复核结果", "复核意见",
];
const roleColumns = ["角色", "日语", "全句假名", "参考译文"];
const sectionColumns = ["段落", "日语", "全句假名", "参考译文"];
const contrastColumns = ["日语原例", "全句假名", "参考译文"];
const optional = (field: string) => field === "—" ? "" : field;
const firstRoundStatuses = new Set(["正确", "已修订"]);
const kana = /^[\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u;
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
  if (!firstRoundStatuses.has(firstRound)) throw new Error(`${source} 第 ${line} 行缺少首轮复核结果。`);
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
  return tableRows(markdown, vocabularyColumns).map(({ cells, line }) => {
    const [sourceId, title, reading, pos, priority, originalMeaning, collocation, text, exampleReading, zh, status] = cells;
    const owner = sourceId.match(/`([0-9a-f]{10})`/u)?.[1] ??
      (sourceId === "增补" && title === "誠に" ? "n3-local-makoto" : undefined);
    if (!owner || !title || !kana.test(reading) || !pos || !originalMeaning) {
      throw new Error(`N3 词卡第 ${line} 行的词形、读音或来源编号不符。`);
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
      zhTrap: reminder?.[3], zhRelation, source: reviewedRow(n3SourcePaths.vocabulary, line, status),
    };
  });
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
  return headings.flatMap((start, index) => {
    const heading = idPattern.exec(lines[start].slice(3));
    if (!heading) return [];
    const [, owner, title] = heading;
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
    return [{ owner, title, explanation, grammarOwners, targetWords, examples, source: { source, line: start + 1 } }];
  });
}
