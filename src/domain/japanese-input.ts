import { toKana } from "wanakana";

export function transliterateJapaneseInput(value: string, preview = false): string {
  const keepPending = preview && !/^n$/iu.test(value.trim());
  return value.replace(/[a-z][a-z'-]*/gi, (romaji: string, offset: number) => {
    return toKana(romaji.toLowerCase(), { IMEMode: keepPending && offset + romaji.length === value.length });
  });
}
