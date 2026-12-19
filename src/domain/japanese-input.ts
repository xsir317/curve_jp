import { toHiragana, toKana } from "wanakana";

export function transliterateJapaneseInput(value: string): string {
  return value.replace(/(?<=n)[’‘＇]/giu, "'").replace(/[a-z][a-z'-]*/gi, (romaji: string) => {
    // Accept IME-style final nn as one ん, while preserving N-row syllables such as the na in annai.
    const keys = romaji.toLowerCase().replace(/n{2,}$/u, (nasals) => "n".repeat(Math.ceil(nasals.length / 2)));
    return toKana(keys);
  });
}

// Before a vowel or y, n can begin a syllable or end the preceding mora.
// Only split runs after a vowel or kana. An explicit apostrophe always wins.
const boundary = /(?<=[aeiouぁ-ゖァ-ヺー])(n{1,3})(?=[aiueo]|y[auo])/gu;

const separatedN = (run: string) => run === "nnn" ? "n'n" : "n'";

export function nasalGuide(value: string) {
  const input = value.toLowerCase();
  for (const match of input.matchAll(boundary)) {
    const start = match.index + match[0].length;
    const next = input.slice(start, start + (input[start] === "y" ? 2 : 1));
    return separatedN(match[0]) + next;
  }
}

const hiragana = (text: string) => toHiragana(text, { passRomaji: true });

// Match each boundary against the expected prefix, never enumerate 2^n spellings.
// The usual n-row and the separated vowel/y have distinct kana at the boundary.
export function nasalSpelling(raw: string, expected: string): string | undefined {
  const input = raw.normalize("NFKC").trim().toLowerCase();
  const target = hiragana(expected.normalize("NFKC"));
  if (!target.includes("ん") || !input.includes("n")) return;
  const parts = input.split(boundary);
  if (parts.length === 1 || hiragana(transliterateJapaneseInput(input)) === target) return;
  let offset = hiragana(transliterateJapaneseInput(parts[0])).length;
  for (let i = 1; i < parts.length; i += 2) {
    const usual = hiragana(transliterateJapaneseInput(parts[i] + parts[i + 1]));
    if (target.startsWith(usual, offset)) {
      offset += usual.length;
      continue;
    }
    parts[i] = separatedN(parts[i]);
    const split = hiragana(transliterateJapaneseInput(parts[i] + parts[i + 1]));
    if (!target.startsWith(split, offset)) return;
    offset += split.length;
  }
  const spelling = parts.join("");
  return hiragana(transliterateJapaneseInput(spelling)) === target ? spelling : undefined;
}

export function nasalFeedback(raw: string | undefined, readings: readonly string[], feedback = "") {
  if (!raw || !/[nｎ]/iu.test(raw)) return feedback;
  const compact = (value: string) => value.normalize("NFKC").replace(/[\s、。,.!?]+/gu, "");
  const input = compact(raw);
  const usual = hiragana(transliterateJapaneseInput(input));
  if (readings.some((reading) => hiragana(compact(reading)) === usual)) return feedback;
  for (const reading of readings) {
    const spelling = nasalSpelling(input, compact(reading));
    if (spelling) {
      const note = `本题按「${reading}」判对。原预览的假名与本题读音不符。用单引号分开「ん」，写作 ${spelling}。`;
      // Keep teaching explanations, but avoid a second success verdict or repeated reading.
      if (feedback === `可读作「${reading}」。`) return note;
      return note + feedback.replace(/^答对了。/u, "");
    }
  }
  return feedback;
}
