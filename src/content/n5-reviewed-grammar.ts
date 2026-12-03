import { z } from "zod";
import { ExplanationSchema, GrammarSkeletonSchema, KnowledgePointSchema } from "../domain/content.ts";
import { NonBlankText } from "../domain/fields.ts";
import type { ContentCatalog } from "./load.ts";
import { readMountedN5Audio, readMountedN5Text } from "./n5-mounted-content.ts";
import { findReviewedN5ExampleAudio, mergeReviewedN5Example } from "./n5-reviewed-examples.ts";

const textList = z.array(NonBlankText);
const review = z.object({ status: z.literal("approved"), source: NonBlankText, version: NonBlankText, note: z.string() });
const reviewedPayload = z.object({ review, content: z.unknown() });
const sentence = z.object({ id: NonBlankText, text: NonBlankText, reading: NonBlankText, zh: NonBlankText,
  spoken: NonBlankText.optional() });
const exerciseFields = { prompt: NonBlankText, answers: textList.min(1) };
const exercise = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("fill"), ...exerciseFields }),
  z.object({ kind: z.literal("choice"), ...exerciseFields, options: textList.min(2) })
    .refine(({ options, answers }) => new Set(options).size === options.length && answers.every((answer) => options.includes(answer)),
      "选择题答案必须出现在选项中"),
]);
const grammarRecord = z.object({
  item: z.object({
    id: NonBlankText, referenceIds: textList.min(1), pattern: NonBlankText, track: z.enum(["recognize", "produce"]),
    exercise, formation: NonBlankText.optional(), usage: NonBlankText.optional(), contrasts: textList.optional(),
    example: sentence.optional(),
    reuse: z.object({ exampleIds: textList.min(1), explanationId: NonBlankText }).optional(),
  }),
  note: ExplanationSchema.optional(),
  examples: z.array(sentence).min(1),
});
const kanjiRecord = z.object({
  id: NonBlankText, form: NonBlankText, reading: NonBlankText,
  kind: z.enum(["on", "kun", "contextual", "whole-word"]),
  examples: z.array(z.object({ form: NonBlankText, reading: NonBlankText, wordId: NonBlankText.optional() })).min(1),
  note: NonBlankText.optional(),
});

function readRecords<T extends z.ZodType>(directory: string, kind: "grammar" | "kanji", schema: T,
  contentId: (value: z.output<T>) => string) {
  return [...readMountedN5Text(directory, kind)].map(([id, { version, payload }]) => {
    const entry = reviewedPayload.parse(payload);
    const content = schema.parse(entry.content);
    if (contentId(content) !== id) throw new Error(`已审语法或读音的正文编号不符 ${id}`);
    return { id, version, review: entry.review, content };
  });
}

export function readMountedN5GrammarRecords(directory: string) {
  return readRecords(directory, "grammar", grammarRecord, ({ item }) => item.id);
}

export function readMountedN5KanjiRecords(directory: string) {
  return readRecords(directory, "kanji", kanjiRecord, ({ id }) => id);
}

export function bindMountedReviewedGrammar(catalog: ContentCatalog, directory: string): ContentCatalog {
  const audio = readMountedN5Audio(directory);
  const knowledgePoints = new Map(catalog.knowledgePoints.map((entry) => [entry.id, entry]));
  const explanations = new Map(catalog.explanations.map((entry) => [entry.id, entry]));
  const materials = new Map(catalog.materials.map((entry) => [entry.id, entry]));
  const grammarSkeleton = new Map(catalog.grammarSkeleton.map((entry) => [entry.id, entry]));
  const existingReferences = new Set(grammarSkeleton.keys());

  for (const { id, version, content: { item, note, examples } } of readMountedN5GrammarRecords(directory)) {
    const prior = knowledgePoints.get(id);
    if (prior && (prior.type !== "grammar" || prior.pattern !== item.pattern)) throw new Error(`已审语法与现有编号冲突 ${id}`);
    const explanationId = prior?.explanation_id ?? item.reuse?.explanationId ?? `exp.${id}`;
    const previousExplanation = explanations.get(explanationId);

    const target = { kind: "grammar", id, version };
    for (const example of examples) mergeReviewedN5Example(materials, example, id, findReviewedN5ExampleAudio(audio, target, example));

    if (item.reuse) {
      if (!prior || !note || note.id !== explanationId || !previousExplanation ||
        item.reuse.exampleIds.some((exampleId) => !examples.some(({ id: sampleId }) => sampleId === exampleId))) {
        throw new Error(`找不到复用的语法讲解或例句 ${id}`);
      }
    } else {
      if (!item.usage || !item.formation) throw new Error(`已审语法缺少讲解或接续 ${id}`);
      if (!prior) knowledgePoints.set(id, KnowledgePointSchema.parse({
        id, type: "grammar", pattern: item.pattern, meaning: item.usage, explanation_id: explanationId,
        levels: ["N5"], usage: ["通用"], corpus_freq: {}, relations: { prereq: [], confusable: [] },
      }));
      explanations.set(explanationId, {
        id: explanationId, body: [item.usage, item.formation, ...item.contrasts ?? []].join("\n"),
        examples: [...new Set([...previousExplanation?.examples ?? [], ...examples.map(({ id }) => id)])],
        contrasts: previousExplanation?.contrasts ?? [],
      });
    }

    for (const referenceId of item.referenceIds) {
      const reference = grammarSkeleton.get(referenceId) ?? GrammarSkeletonSchema.parse({
        id: referenceId, pattern: item.pattern, levels: ["N5"], sample_ids: [],
      });
      if (!existingReferences.has(referenceId) && reference.pattern !== item.pattern) {
        throw new Error(`新增参考句型对应了多个不同的句型 ${referenceId}`);
      }
      grammarSkeleton.set(referenceId, { ...reference, sample_ids: [...new Set([...reference.sample_ids, id])] });
    }
  }

  for (const { id, content } of readMountedN5KanjiRecords(directory)) {
    const { form, reading, kind, examples, note } = content;
    const prior = knowledgePoints.get(id);
    if (prior && (prior.type !== "kanji_reading" || prior.form !== form || prior.reading !== reading)) {
      throw new Error(`已审汉字读音与现有编号冲突 ${id}`);
    }
    const explanationId = prior?.explanation_id ?? `exp.${id}`;
    knowledgePoints.set(id, KnowledgePointSchema.parse({
      id, type: "kanji_reading", form, reading, levels: ["N5"], usage: [kind], corpus_freq: {},
      relations: { prereq: [], confusable: [] }, ...prior, explanation_id: explanationId,
    }));
    if (!explanations.has(explanationId)) explanations.set(explanationId, {
      id: explanationId, body: [...examples.map(({ form, reading }) => `${form}（${reading}）`), ...(note ? [note] : [])].join("\n"),
      examples: [], contrasts: [],
    });
    for (const example of examples) {
      if (!example.wordId) continue;
      const word = knowledgePoints.get(example.wordId);
      if (word?.type !== "word" || word.form !== example.form || word.reading !== example.reading) {
        throw new Error(`汉字读音与已审例词不符 ${id} ${example.wordId}`);
      }
      knowledgePoints.set(word.id, { ...word,
        relations: { ...word.relations, composed_of: [...new Set([...word.relations.composed_of ?? [], id])] } });
    }
  }

  return { ...catalog, knowledgePoints: [...knowledgePoints.values()], explanations: [...explanations.values()],
    materials: [...materials.values()], grammarSkeleton: [...grammarSkeleton.values()] };
}
