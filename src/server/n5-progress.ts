import type { ContentCatalog } from "../content/load.ts";
import { MASTERY_DIMENSIONS_BY_TYPE, type MasteryDimension } from "../domain/content.ts";
import type { LearnerEvent } from "../domain/learner.ts";
import { wordPracticeDimensions, type N5Progress, type N5ProgressGroup, type ProgressCounts, type ProgressItem } from "../domain/study.ts";
import { isKanaMastered, replayKanaEvents, type KanaItem, type KanaMastery } from "./kana-study.ts";
import { isMastered, replayMastery } from "./mastery.ts";
import { assessedStarterDimensions } from "./mastery-dimensions.ts";

function countProgress(items: readonly ProgressItem[]): ProgressCounts {
  const counts = { total: items.length, mastered: 0, learning: 0, unlearned: 0, unavailable: 0 };
  for (const { state } of items) counts[state] += 1;
  return counts;
}

function unavailableGroup(
  id: N5ProgressGroup["id"],
  label: string,
  plannedDimensions: readonly MasteryDimension[],
  entries: Omit<ProgressItem, "state">[],
): N5ProgressGroup {
  const items = entries.map((entry): ProgressItem => ({ ...entry, state: "unavailable" }));
  return {
    id, label, items, ...countProgress(items),
    dimensions: plannedDimensions.map((label) => ({ label, mastered: 0, total: items.length })),
  };
}

function kanaGroup(id: "hiragana" | "katakana", label: string, kana: KanaItem[], mastery: KanaMastery[]): N5ProgressGroup {
  const kanaDimensions = MASTERY_DIMENSIONS_BY_TYPE.kana;
  const practised = new Set(mastery.map(({ item }) => item));
  const mastered = new Set(mastery.filter(isKanaMastered).map(({ item, dim }) => `${item}:${dim}`));
  const items = kana.map(({ id, form, reading }): ProgressItem => {
    const fullyMastered = kanaDimensions.every((dim) => mastered.has(`${id}:${dim}`));
    const state = fullyMastered ? "mastered" : practised.has(id) ? "learning" : "unlearned";
    return { id, label: form, detail: reading, state };
  });
  return {
    id, label, items, ...countProgress(items),
    dimensions: kanaDimensions.map((label) => ({
      label, total: kana.length, mastered: kana.filter(({ id }) => mastered.has(`${id}:${label}`)).length,
    })),
  };
}

function wordGroup(catalog: ContentCatalog, completedLessons: ReadonlySet<string>, events: readonly LearnerEvent[], user: string, now: Date) {
  const entries = catalog.vocabularySkeleton.filter(({ levels }) => levels.includes("N5"))
    .map(({ form, readings }) => ({ id: `word:${form}`, label: form, detail: readings.join("／") }));
  const applicable = assessedStarterDimensions(catalog, completedLessons);
  const words = catalog.knowledgePoints.filter((item) => item.type === "word")
    .filter(({ id, levels }) => levels.includes("N5") && applicable.has(id));
  if (!words.length) return unavailableGroup("words", "N5 词汇", MASTERY_DIMENSIONS_BY_TYPE.word, entries);

  const wordIds = new Set(words.map(({ id }) => id));
  const cards = replayMastery(events.filter((event) => "item" in event && wordIds.has(event.item)), user, now);
  const attempted = new Set(cards.filter(({ item, dim }) => applicable.get(item)?.has(dim)).map(({ item }) => item));
  const mastered = new Set(cards.filter(isMastered).map(({ item, dim }) => `${item}:${dim}`));
  const byForm = new Map<string, typeof words>();
  for (const word of words) {
    const form = word.form.normalize("NFKC");
    const senses = byForm.get(form) ?? [];
    senses.push(word);
    byForm.set(form, senses);
  }
  const items: ProgressItem[] = entries.map((entry) => {
    const senses = byForm.get(entry.label.normalize("NFKC"));
    if (!senses) return { ...entry, state: "unavailable" };
    const allMastered = senses.every(({ id }) => [...applicable.get(id)!].every((dim) => mastered.has(`${id}:${dim}`)));
    const state = allMastered ? "mastered" : senses.some(({ id }) => attempted.has(id)) ? "learning" : "unlearned";
    return { ...entry, state };
  });
  const dimensions = wordPracticeDimensions.map((label) => {
    const eligible = words.filter(({ id }) => applicable.get(id)?.has(label));
    return { label, mastered: eligible.filter(({ id }) => mastered.has(`${id}:${label}`)).length, total: eligible.length };
  });
  let wordPractice: N5ProgressGroup["wordPractice"];
  for (const dimension of wordPracticeDimensions) {
    for (const comparedWith of wordPracticeDimensions) {
      if (dimension === comparedWith) continue;
      const common = words.filter(({ id }) => applicable.get(id)?.has(dimension) && applicable.get(id)?.has(comparedWith));
      const fewer = common.filter(({ id }) => mastered.has(`${id}:${comparedWith}`)).length -
        common.filter(({ id }) => mastered.has(`${id}:${dimension}`)).length;
      if (fewer >= 2 && (!wordPractice || fewer > wordPractice.fewer)) wordPractice = { dimension, comparedWith, fewer };
    }
  }
  return { id: "words" as const, label: "N5 词汇", items, ...countProgress(items), dimensions, wordPractice };
}

export function buildN5Progress({ catalog, events, user, now, scheduleHiragana = true,
  katakanaAvailable = false, scheduleKatakana = katakanaAvailable, completedStarterLessons = new Set<string>() }: {
  catalog: ContentCatalog;
  events: readonly LearnerEvent[];
  user: string;
  now: Date;
  scheduleHiragana?: boolean;
  katakanaAvailable?: boolean;
  scheduleKatakana?: boolean;
  completedStarterLessons?: ReadonlySet<string>;
}): N5Progress {
  const kana = catalog.knowledgePoints.filter((item) => item.type === "kana");
  const hiragana = kana.filter(({ form }) => /^[ぁ-ゖ]$/u.test(form));
  const katakana = kana.filter(({ form }) => /^[ァ-ヶ]$/u.test(form));
  const hiraMastery = replayKanaEvents(events, user, now, hiragana);
  const kataMastery = katakanaAvailable ? replayKanaEvents(events, user, now, katakana) : [];

  // Words and grammar are counted at the reference-list granularity, one entry per
  // form or pattern. Draft examples and their senses do not change the course scope.
  const groups: N5ProgressGroup[] = [
    kanaGroup("hiragana", "平假名", hiragana, hiraMastery),
    katakanaAvailable ? kanaGroup("katakana", "片假名", katakana, kataMastery)
      : unavailableGroup("katakana", "片假名", MASTERY_DIMENSIONS_BY_TYPE.kana,
        katakana.map(({ id, form, reading }) => ({ id, label: form, detail: reading }))),
    wordGroup(catalog, completedStarterLessons, events, user, now),
    unavailableGroup("grammar", "N5 语法", MASTERY_DIMENSIONS_BY_TYPE.grammar, catalog.grammarSkeleton
      .filter(({ levels }) => levels.includes("N5"))
      .map(({ id, pattern }) => ({ id, label: pattern }))),
  ];
  const counts = countProgress(groups.flatMap(({ items }) => items));
  return {
    ...counts,
    percent: counts.total ? Math.round(counts.mastered * 1000 / counts.total) / 10 : 0,
    nextDue: [...(scheduleHiragana ? hiraMastery : []), ...(scheduleKatakana ? kataMastery : [])]
      .map(({ due }) => due).sort()[0] ?? null,
    groups,
  };
}
