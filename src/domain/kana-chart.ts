import type { KnowledgePoint } from "./content.ts";
import { kanaTypingKey } from "./kana-typing.ts";

export const VOWELS = ["a", "i", "u", "e", "o"];

export type KanaChartEntry = {
  hiragana: string;
  katakana: string;
  reading: string;
  inputKey?: string;
  hiraganaOrigin: string;
  katakanaOrigin: string;
  audio: string;
};

export type KanaChartRow = { heading: string; cells: (KanaChartEntry | null)[] };

const basicRows = [
  ["あ行", "あいうえお"],
  ["か行", "かきくけこ"],
  ["さ行", "さしすせそ"],
  ["た行", "たちつてと"],
  ["な行", "なにぬねの"],
  ["は行", "はひふへほ"],
  ["ま行", "まみむめも"],
  ["や行", "や ゆ よ"],
  ["ら行", "らりるれろ"],
  ["わ行", "わ   を"],
] as const;

const markedRows = [
  ["が行", "がぎぐげご"],
  ["ざ行", "ざじずぜぞ"],
  ["だ行", "だぢづでど"],
  ["ば行", "ばびぶべぼ"],
  ["ぱ行", "ぱぴぷぺぽ"],
] as const;

export function buildKanaChart(knowledgePoints: readonly KnowledgePoint[]) {
  const byForm = new Map(knowledgePoints.filter((item) => item.type === "kana").map((item) => [item.form, item]));

  function originOf(form: string) {
    const base = form.normalize("NFD")[0];
    const item = byForm.get(base);
    if (!item) throw new Error(`五十音图缺少「${base}」的字源`);
    return item.origin;
  }

  function entry(form: string): KanaChartEntry {
    const hiragana = byForm.get(form);
    const katakana = byForm.get(String.fromCharCode(form.charCodeAt(0) + 0x60));
    if (!hiragana?.audio || !katakana) throw new Error(`五十音图缺少「${form}」的字形或音频`);
    const inputKey = kanaTypingKey(form);
    return {
      hiragana: form, katakana: katakana.form, reading: hiragana.reading,
      ...(inputKey && { inputKey }),
      hiraganaOrigin: originOf(form), katakanaOrigin: originOf(katakana.form), audio: `/${hiragana.audio}`,
    };
  }

  function rows(definitions: readonly (readonly [string, string])[]): KanaChartRow[] {
    return definitions.map(([heading, forms]) => ({
      heading,
      cells: Array.from(forms, (form) => form === " " ? null : entry(form)),
    }));
  }

  return { basic: rows(basicRows), marked: rows(markedRows), nasal: entry("ん") };
}
