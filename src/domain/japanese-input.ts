import { toKana } from "wanakana";

export function transliterateJapaneseInput(value: string, preview = false): string {
  return value.replace(/[a-z][a-z'-]*/gi, (romaji: string, offset: number) => {
    return toKana(romaji.toLowerCase(), { IMEMode: preview && offset + romaji.length === value.length });
  });
}
