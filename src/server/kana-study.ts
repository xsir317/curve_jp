import { toHiragana } from "wanakana";
import { MASTERY_DIMENSIONS_BY_TYPE, type KnowledgePoint } from "../domain/content.ts";
import { nasalSpelling, transliterateJapaneseInput } from "../domain/japanese-input.ts";
import type { LearnerEvent } from "../domain/learner.ts";
import { isMastered, replayMastery, type MasteryCard } from "./mastery.ts";
import { planStudyDay, type StudyDailyPlan } from "./study-planner.ts";

const dimensions = MASTERY_DIMENSIONS_BY_TYPE.kana;

export type KanaItem = Extract<KnowledgePoint, { type: "kana" }>;
export type KanaDimension = (typeof dimensions)[number];
export type KanaMastery = MasteryCard<KanaDimension>;
export type KanaDailyPlan = StudyDailyPlan<KanaDimension>;
export type KanaScript = "hiragana" | "katakana";

export function replayKanaEvents(events: readonly LearnerEvent[], user: string, now: Date, kana: readonly KanaItem[]): KanaMastery[] {
  const ids = new Set(kana.map(({ id }) => id));
  const relevant = events.filter((event) => "outcome" in event && ids.has(event.item));
  return replayMastery(relevant, user, now).filter(
    (card): card is KanaMastery => dimensions.some((dim) => dim === card.dim),
  );
}

export { isMastered as isKanaMastered };

export const kanaAnswerSeconds = 15;
export const kanaIntroductionSeconds = 20;

function isVoiced(form: string): boolean {
  return /[\u3099\u309a]/u.test(form.normalize("NFD"));
}

export function planKanaDay({ date, now, budgetMinutes, kana, mastery, script = "hiragana", reviewOnly, includeReviews }: {
  date: string;
  now: Date;
  budgetMinutes: number;
  kana: readonly KanaItem[];
  mastery: readonly KanaMastery[];
  script?: KanaScript;
  reviewOnly?: boolean;
  includeReviews?: boolean;
}): KanaDailyPlan {
  const hiragana = /^[ぁ-ゖ]$/u;
  const scriptItems = kana.filter(({ form }) => (script === "hiragana" ? hiragana : /^[ァ-ヶ]$/u).test(form));
  const graduatedPrerequisites = new Set(script === "katakana" ? kana.filter(({ form }) => hiragana.test(form)).map(({ id }) => id) : []);
  const passed = new Set(mastery.filter(({ hasPassed }) => hasPassed).map(({ item, dim }) => `${item}:${dim}`));
  const finishedClearKana = scriptItems.every(({ id, form }) => isVoiced(form)
    || dimensions.every((dim) => passed.has(`${id}:${dim}`)));
  const voiced = new Set(scriptItems.filter(({ form }) => isVoiced(form)).map(({ id }) => id));
  return planStudyDay({
    date, now, budgetMinutes, mastery, reviewOnly, includeReviews,
    targets: scriptItems.map(({ id, relations }) => ({
      id, dimensions, prerequisites: relations.prereq.filter((prerequisite) => !graduatedPrerequisites.has(prerequisite)),
      introductionSeconds: kanaIntroductionSeconds, answerSeconds: kanaAnswerSeconds,
    })),
    prerequisiteTargets: kana.map(({ id }) => ({ id, dimensions })),
    isNewEligible: ({ id }) => finishedClearKana || !voiced.has(id),
  });
}

const exactRomaji: ReadonlyMap<string, string> = new Map([["wo", "を"], ["di", "ぢ"], ["du", "づ"]]);
const homophones: Readonly<Record<string, string>> = { を: "お", ぢ: "じ", づ: "ず" };

export function gradeKanaAnswer(expectedKana: string, raw: string, allowHomophones = true): boolean {
  const folded = raw.normalize("NFKC").trim().toLowerCase();
  const actual = toHiragana(exactRomaji.get(folded) ?? transliterateJapaneseInput(folded), { passRomaji: true });
  if (!/^[ぁ-ゖー]+$/u.test(actual)) return false;

  const expected = toHiragana(expectedKana.normalize("NFKC"), { passRomaji: true });
  if (actual === expected) return true;
  if (expected.includes("ん") && nasalSpelling(folded, expected)) return true;
  if (!allowHomophones) return false;
  const phonetic = (value: string) => value.replace(/[をぢづ]/gu, (kana) => homophones[kana]);
  return phonetic(actual) === phonetic(expected);
}
