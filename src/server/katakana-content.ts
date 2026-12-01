import practice from "../../content/katakana-practice.json" with { type: "json" };
import type { ContentCatalog } from "../content/load.ts";

const smallKana: Readonly<Record<string, string>> = {
  ァ: "ア", ィ: "イ", ゥ: "ウ", ェ: "エ", ォ: "オ", ッ: "ツ",
  ャ: "ヤ", ュ: "ユ", ョ: "ヨ", ヮ: "ワ",
};

type PracticeWord = Readonly<{ id: string; form: string; meaning: string; prerequisites: readonly string[] }>;

export const katakanaPracticeWords: readonly PracticeWord[] = practice.map((word) => ({
  ...word,
  prerequisites: [...new Set(Array.from(word.form.replaceAll("ー", ""), (kana) => `k.${smallKana[kana] ?? kana}`))],
}));

// The reviewed starter curriculum ends its core track at lesson 25. Lessons 26–34 are optional.
const coreLessons = Array.from({ length: 25 }, (_, index) => `starter.${String(index + 1).padStart(2, "0")}`);
const coreWordCount = 150;
// Nominal judgment, existence, and object-marked polite verbs are the starter core patterns.
const coreGrammar = ["g.は.主題", "g.です.名詞", "g.が.主語", "g.ます.1", "g.を.対象"];

export function katakanaEligible(
  catalog: Pick<ContentCatalog, "starterLessons" | "knowledgePoints">,
  completed: ReadonlySet<string>,
): boolean {
  const lessons = new Map(catalog.starterLessons.map((lesson) => [lesson.id, lesson]));
  if (!coreLessons.every((id) => lessons.has(id) && completed.has(id))) return false;

  const targets = new Set(coreLessons.flatMap((id) => lessons.get(id)!.targets));
  const covered = catalog.knowledgePoints.filter(({ id }) => targets.has(id));
  const words = covered.filter((item) => item.type === "word");
  const grammar = new Set(covered.filter((item) => item.type === "grammar").map(({ id }) => id));
  return new Set(words.map(({ form }) => form.normalize("NFKC"))).size >= coreWordCount &&
    words.some(({ id }) => id === "w.ある.1") && coreGrammar.every((id) => grammar.has(id));
}
