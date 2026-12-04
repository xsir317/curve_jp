import { toKana } from "wanakana";

export function transliterateJapaneseInput(value: string): string {
  return value.replace(/[a-z][a-z'-]*/gi, (romaji: string) => {
    // Accept IME-style final nn as one ん, while preserving N-row syllables such as the na in annai.
    const keys = romaji.toLowerCase().replace(/n{2,}$/u, (nasals) => "n".repeat(Math.ceil(nasals.length / 2)));
    return toKana(keys);
  });
}
