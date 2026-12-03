import type { ContentCatalog } from "../content/load.ts";
import type { N5StudyUnit } from "../content/n5-study-curriculum.ts";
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

type Assessed = ReturnType<typeof assessedStarterDimensions>;

function wordGroup(catalog: ContentCatalog, applicable: Assessed, events: readonly LearnerEvent[], user: string, now: Date, fullCourse: boolean) {
  const entries = catalog.vocabularySkeleton.filter(({ levels }) => levels.includes("N5"))
    .map(({ form, readings }) => ({ id: `word:${form}`, label: form, detail: readings.join("／") }));
  const words = catalog.knowledgePoints.filter((item) => item.type === "word")
    .filter(({ id, levels }) => levels.includes("N5") && applicable.has(id));
  if (fullCourse) {
    const forms = new Set(entries.map(({ label }) => label.normalize("NFKC")));
    for (const { form, reading } of words) {
      if (!forms.has(form.normalize("NFKC"))) entries.push({ id: `word:${form}`, label: form, detail: reading });
      forms.add(form.normalize("NFKC"));
    }
  }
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
  const dimensions = (fullCourse ? MASTERY_DIMENSIONS_BY_TYPE.word : wordPracticeDimensions).map((label) => {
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

function grammarGroup(catalog: ContentCatalog, applicable: Assessed, events: readonly LearnerEvent[], user: string, now: Date,
  fullCourse: boolean): N5ProgressGroup {
  const entries = catalog.grammarSkeleton.filter(({ levels }) => levels.includes("N5"));
  if (fullCourse) {
    const linked = new Set(entries.flatMap(({ sample_ids }) => sample_ids));
    for (const item of catalog.knowledgePoints) {
      if (item.type === "grammar" && applicable.has(item.id) && !linked.has(item.id)) {
        entries.push({ id: item.id, pattern: item.pattern, levels: item.levels, sample_ids: [item.id] });
      }
    }
  }
  const ids = new Set(entries.flatMap(({ sample_ids }) => sample_ids.filter((id) => applicable.has(id))));
  const grammarDimensions = MASTERY_DIMENSIONS_BY_TYPE.grammar;
  if (!ids.size) return unavailableGroup("grammar", "N5 语法", grammarDimensions,
    entries.map(({ id, pattern }) => ({ id, label: pattern })));

  const cards = replayMastery(events.filter((event) => "item" in event && ids.has(event.item)), user, now)
    .filter(({ item, dim }) => applicable.get(item)?.has(dim));
  const attempted = new Set(cards.map(({ item }) => item));
  const mastered = new Set(cards.filter(isMastered).map(({ item, dim }) => `${item}:${dim}`));
  const samplesFor = (samples: readonly string[]) => samples.filter((id) => ids.has(id));
  const items = entries.map(({ id, pattern, sample_ids }): ProgressItem => {
    const samples = samplesFor(sample_ids);
    const state = !samples.length ? "unavailable"
      : samples.every((sample) => [...applicable.get(sample)!].every((dim) => mastered.has(`${sample}:${dim}`))) ? "mastered"
      : samples.some((sample) => attempted.has(sample)) ? "learning" : "unlearned";
    return { id, label: pattern, state };
  });
  const dimensions = grammarDimensions.map((label) => {
    const eligible = [...ids].filter((id) => applicable.get(id)?.has(label));
    return { label, total: eligible.length, mastered: eligible.filter((id) => mastered.has(`${id}:${label}`)).length };
  });
  return { id: "grammar", label: "N5 语法", items, ...countProgress(items), dimensions };
}

function kanjiGroup(units: readonly N5StudyUnit[], events: readonly LearnerEvent[], user: string, now: Date): N5ProgressGroup {
  const readings = units.filter(({ type }) => type === "kanji_reading");
  const ids = new Set(readings.map(({ id }) => id));
  const cards = new Map(replayMastery(events.filter((event) => "item" in event && ids.has(event.item)), user, now)
    .filter(({ dim }) => dim === "读音").map((card) => [card.item, card]));
  const items = readings.map(({ id, title }): ProgressItem => ({
    id, label: title, state: isMastered(cards.get(id)) ? "mastered" : cards.has(id) ? "learning" : "unlearned",
  }));
  const counts = countProgress(items);
  return { id: "kanji", label: "N5 汉字读音", items, ...counts,
    dimensions: [{ label: "读音", mastered: counts.mastered, total: counts.total }] };
}

export function buildN5Progress({ catalog, events, user, now, scheduleHiragana = true,
  katakanaAvailable = false, scheduleKatakana = katakanaAvailable, completedStarterLessons = new Set<string>(), units }: {
  catalog: ContentCatalog;
  events: readonly LearnerEvent[];
  user: string;
  now: Date;
  scheduleHiragana?: boolean;
  katakanaAvailable?: boolean;
  scheduleKatakana?: boolean;
  completedStarterLessons?: ReadonlySet<string>;
  units?: readonly N5StudyUnit[];
}): N5Progress {
  const kana = catalog.knowledgePoints.filter((item) => item.type === "kana");
  const hiragana = kana.filter(({ form }) => /^[ぁ-ゖ]$/u.test(form));
  const katakana = kana.filter(({ form }) => /^[ァ-ヶ]$/u.test(form));
  const hiraMastery = replayKanaEvents(events, user, now, hiragana);
  const kataMastery = katakanaAvailable ? replayKanaEvents(events, user, now, katakana) : [];
  const assessed = assessedStarterDimensions(catalog, completedStarterLessons);
  for (const { id, questions } of units ?? []) {
    assessed.set(id, new Set([...(assessed.get(id) ?? []), ...questions.map(({ dimension }) => dimension)]));
  }

  // Words and grammar are counted at the reference-list granularity, one entry per
  // form or pattern. Draft examples and their senses do not change the course scope.
  const groups: N5ProgressGroup[] = [
    kanaGroup("hiragana", "平假名", hiragana, hiraMastery),
    katakanaAvailable ? kanaGroup("katakana", "片假名", katakana, kataMastery)
      : unavailableGroup("katakana", "片假名", MASTERY_DIMENSIONS_BY_TYPE.kana,
        katakana.map(({ id, form, reading }) => ({ id, label: form, detail: reading }))),
    wordGroup(catalog, assessed, events, user, now, Boolean(units)),
    grammarGroup(catalog, assessed, events, user, now, Boolean(units)),
    ...(units ? [kanjiGroup(units, events, user, now)] : []),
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
