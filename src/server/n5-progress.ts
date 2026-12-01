import type { ContentCatalog } from "../content/load.ts";
import { MASTERY_DIMENSIONS_BY_TYPE, type MasteryDimension } from "../domain/content.ts";
import type { LearnerEvent } from "../domain/learner.ts";
import { isKanaMastered, replayKanaEvents } from "./kana-study.ts";

export type ProgressItemState = "mastered" | "learning" | "unlearned" | "unavailable";

type ProgressItem = { id: string; label: string; detail?: string; state: ProgressItemState };
type ProgressCounts = Record<ProgressItemState, number> & { total: number };

type N5ProgressGroup = ProgressCounts & {
  id: "hiragana" | "katakana" | "words" | "grammar";
  label: string;
  dimensions: { label: MasteryDimension; mastered: number; total: number }[];
  items: ProgressItem[];
};

export type N5Progress = ProgressCounts & {
  percent: number;
  nextDue: string | null;
  groups: N5ProgressGroup[];
};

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

export function buildN5Progress({ catalog, events, user, now }: {
  catalog: ContentCatalog;
  events: readonly LearnerEvent[];
  user: string;
  now: Date;
}): N5Progress {
  const kana = catalog.knowledgePoints.filter((item) => item.type === "kana");
  const kanaDimensions = MASTERY_DIMENSIONS_BY_TYPE.kana;
  const hiragana = kana.filter(({ form }) => /^[ぁ-ゖ]$/u.test(form));
  const mastery = replayKanaEvents(events, user, now, hiragana);
  const practised = new Set(mastery.map(({ item }) => item));
  const mastered = new Set(mastery.filter(isKanaMastered).map(({ item, dim }) => `${item}:${dim}`));
  const hiraganaItems = hiragana.map(({ id, form, reading }): ProgressItem => {
    const fullyMastered = kanaDimensions.every((dim) => mastered.has(`${id}:${dim}`));
    const state = fullyMastered ? "mastered" : practised.has(id) ? "learning" : "unlearned";
    return { id, label: form, detail: reading, state };
  });

  // Words and grammar are counted at the reference-list granularity, one entry per
  // form or pattern. Draft examples and their senses do not change the course scope.
  const groups: N5ProgressGroup[] = [
    {
      id: "hiragana", label: "平假名", items: hiraganaItems, ...countProgress(hiraganaItems),
      dimensions: kanaDimensions.map((label) => ({
        label, total: hiragana.length,
        mastered: hiragana.filter(({ id }) => mastered.has(`${id}:${label}`)).length,
      })),
    },
    unavailableGroup("katakana", "片假名", kanaDimensions, kana.filter(({ form }) => /^[ァ-ヶ]$/u.test(form))
      .map(({ id, form, reading }) => ({ id, label: form, detail: reading }))),
    unavailableGroup("words", "N5 词汇", MASTERY_DIMENSIONS_BY_TYPE.word, catalog.vocabularySkeleton
      .filter(({ levels }) => levels.includes("N5"))
      .map(({ form, readings }) => ({ id: `word:${form}`, label: form, detail: readings.join("／") }))),
    unavailableGroup("grammar", "N5 语法", MASTERY_DIMENSIONS_BY_TYPE.grammar, catalog.grammarSkeleton
      .filter(({ levels }) => levels.includes("N5"))
      .map(({ id, pattern }) => ({ id, label: pattern }))),
  ];
  const counts = countProgress(groups.flatMap(({ items }) => items));
  return {
    ...counts,
    percent: counts.total ? Math.round(counts.mastered * 1000 / counts.total) / 10 : 0,
    nextDue: mastery.map(({ due }) => due).sort()[0] ?? null,
    groups,
  };
}
