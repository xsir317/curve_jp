import { toRomaji } from "wanakana";
import type { FormalStudyCard } from "../domain/formal-study.ts";

export function consonantHint(reading?: string): string | undefined {
  if (!reading || !/^[ぁ-ゖァ-ヺー]+$/u.test(reading)) return;
  const letters = toRomaji(reading).toLowerCase().replace(/[aeiou'-]/gu, "");
  return /^[b-df-hj-np-tv-z]+$/u.test(letters) ? letters : undefined;
}

export function wordHint(card: FormalStudyCard | undefined, accepted: readonly string[]) {
  if (card?.kind !== "vocabulary" || !card.reading ||
      !(accepted.includes(card.title) || accepted.includes(card.reading))) return;
  return consonantHint(card.reading);
}
