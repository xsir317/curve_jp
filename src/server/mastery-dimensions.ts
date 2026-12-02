import type { ContentCatalog } from "../content/load.ts";
import type { MasteryDimension } from "../domain/content.ts";
import { wordPracticeDimensions, type WordPracticeDimension } from "../domain/study.ts";

export const assessedGrammarDimensions = ["接续", "产出"] as const;

export function wordMasteryDimensions(writing: string, hasListeningQuestion: boolean): WordPracticeDimension[] {
  return wordPracticeDimensions.filter((dim) => dim === "产出" ||
    (dim === "读音" ? /\p{Script=Han}/u.test(writing) : hasListeningQuestion));
}

export function assessedStarterDimensions(catalog: ContentCatalog, completedLessons: ReadonlySet<string>) {
  const lessons = catalog.starterLessons.filter(({ id }) => completedLessons.has(id));
  const targets = new Set(lessons.flatMap(({ targets }) => targets));
  const words = catalog.knowledgePoints.filter((item) => item.type === "word").filter(({ id }) => targets.has(id));
  const prompts = new Map(catalog.starterLessons.flatMap(({ readingPrompts }) => Object.entries(readingPrompts ?? {})));
  const hasDistractors = new Set(words.map(({ id, sense }) => prompts.get(id) ?? sense)).size > 1;
  const recorded = new Set(catalog.vocabularyAudio.flatMap(({ items }) => items));
  const materials = new Set(catalog.materials.map(({ id }) => id));
  const dimensions = new Map<string, Set<MasteryDimension>>(words.map(({ id, form }) =>
    [id, new Set(wordMasteryDimensions(form, hasDistractors && recorded.has(id)))]));
  for (const { targets, grammarReview = [] } of lessons) {
    for (const exercise of grammarReview) {
      if (!targets.includes(exercise.item) || (exercise.dimension === "产出" && !materials.has(exercise.material))) continue;
      const current = dimensions.get(exercise.item) ?? new Set();
      current.add(exercise.dimension);
      dimensions.set(exercise.item, current);
    }
  }
  return dimensions;
}
