import { toRomaji } from "wanakana";
import type { FormalStudyCard } from "../domain/formal-study.ts";

export function consonantHint(reading?: string): string | undefined {
  if (!reading || !/^[ぁ-ゖァ-ヺー]+$/u.test(reading)) return;
  const romaji = toRomaji(reading).toLowerCase();
  const letters = romaji.slice(0, 1) + romaji.slice(1).replace(/[aeiou'-]/gu, "");
  return /^[aeiou]?[b-df-hj-np-tv-z]+$/u.test(letters) ? letters : undefined;
}

export function wordHint(card: FormalStudyCard | undefined, accepted: readonly string[]) {
  if (card?.kind !== "vocabulary" || !card.reading ||
      !(accepted.includes(card.title) || accepted.includes(card.reading))) return;
  return consonantHint(card.reading);
}
