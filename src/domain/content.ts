import { z } from "zod";
import { NonBlankText } from "./fields.ts";

export const MASTERY_DIMENSIONS_BY_TYPE = {
  kana: ["认读", "听辨"],
  word: ["知义", "读音", "听辨", "产出"],
  grammar: ["理解", "接续", "产出"],
  kanji_reading: ["读音"],
} as const;

export const MasteryDimensionSchema = z.enum([...new Set(Object.values(MASTERY_DIMENSIONS_BY_TYPE).flat())]);

export const JlptLevel = z.enum(["N5", "N4", "N3", "N2", "N1"]);
const Levels = z.array(JlptLevel).min(1);
const References = z.array(NonBlankText);

const KnowledgePointFields = {
  id: NonBlankText,
  levels: Levels,
  usage: z.array(NonBlankText),
  corpus_freq: z.record(NonBlankText, z.number().int().positive().nullable()),
  relations: z.strictObject({
    prereq: References,
    composed_of: References.optional(),
    confusable: References,
  }),
  explanation_id: NonBlankText.optional(),
};

const KanaSchema = z.strictObject({
  ...KnowledgePointFields,
  type: z.literal("kana"),
  levels: z.array(JlptLevel),
  form: NonBlankText,
  reading: NonBlankText,
  origin: NonBlankText,
  hint: NonBlankText,
  group: NonBlankText.optional(),
  audio: NonBlankText.optional(),
});

const WordSchema = z.strictObject({
  ...KnowledgePointFields,
  type: z.literal("word"),
  form: NonBlankText,
  reading: NonBlankText,
  alternate_readings: z.array(NonBlankText).optional(),
  pitch: z.number().int().nonnegative().optional(),
  sense: NonBlankText,
  zh_relation: z.enum(["同形同义", "同形近义", "同形异义", "无对应"]),
  zh_trap: NonBlankText.optional(),
  explanation_id: NonBlankText,
});

const GrammarSchema = z.strictObject({
  ...KnowledgePointFields,
  type: z.literal("grammar"),
  pattern: NonBlankText,
  meaning: NonBlankText,
  explanation_id: NonBlankText,
});

const KanjiReadingSchema = z.strictObject({
  ...KnowledgePointFields,
  type: z.literal("kanji_reading"),
  form: NonBlankText,
  reading: NonBlankText,
});

export const KnowledgePointSchema = z.discriminatedUnion("type", [KanaSchema, WordSchema, GrammarSchema, KanjiReadingSchema]);

export const MATERIAL_TYPES = ["sentence", "passage", "dialogue"] as const;

export const MaterialSchema = z.strictObject({
  id: NonBlankText,
  kind: z.enum(MATERIAL_TYPES),
  text: NonBlankText,
  reading: NonBlankText,
  zh: NonBlankText,
  audio: NonBlankText.optional(),
  items: References.min(1),
  domain: NonBlankText,
  source: z.enum(["generated", "curated"]),
  review: z.strictObject({
    status: z.enum(["draft", "approved"]),
    reviewers: z.array(NonBlankText),
  }),
});

const StarterGrammarReviewFields = { item: NonBlankText, hint: NonBlankText, acceptedWriting: NonBlankText.optional() };
const StarterGrammarReviewSchema = z.discriminatedUnion("dimension", [
  z.strictObject({ ...StarterGrammarReviewFields, dimension: z.literal("接续"),
    prompt: NonBlankText, answer: NonBlankText.regex(/^[ぁ-ゖー]+$/u) }),
  z.strictObject({ ...StarterGrammarReviewFields, dimension: z.literal("产出"), material: NonBlankText }),
]);

export const StarterLessonSchema = z.strictObject({
  id: NonBlankText,
  title: NonBlankText,
  optional: z.literal(true).optional(),
  notes: z.array(NonBlankText).optional(),
  dialogue: References.min(2).max(3),
  targets: References.min(1),
  readingPrompts: z.record(NonBlankText, NonBlankText).optional(),
  productionPrompts: z.record(NonBlankText, NonBlankText).optional(),
  grammarReview: z.array(StarterGrammarReviewSchema).optional(),
  dictation: NonBlankText,
  substitution: NonBlankText,
  substitutionPractice: z.strictObject({
    prompt: NonBlankText,
    accepted: z.array(z.strictObject({ text: NonBlankText, reading: NonBlankText })),
  }).optional(),
});

export const ExplanationSchema = z.strictObject({
  id: NonBlankText,
  body: NonBlankText,
  examples: References,
  contrasts: z.array(z.strictObject({ item: NonBlankText, text: NonBlankText })),
});

const ConceptTrigger = z.discriminatedUnion("mode", [
  z.strictObject({ mode: z.literal("after_examples"), min_mastered: z.number().int().positive() }),
  z.strictObject({ mode: z.literal("at_first") }),
]);

export const ConceptSchema = z.strictObject({
  id: NonBlankText,
  type: z.literal("concept"),
  kind: z.enum(["system", "pattern", "pragmatic", "trivia"]),
  title: NonBlankText,
  body_id: NonBlankText,
  levels: Levels,
  trigger: ConceptTrigger,
  applies_to: References.min(1),
  check: References.max(2),
}).refine((concept) => concept.kind !== "trivia" || concept.check.length === 0, {
  path: ["check"],
  message: "趣味知识不设理解题",
});

const StarterConceptCheckSchema = z.strictObject({
  id: NonBlankText,
  prompt: NonBlankText,
  options: z.array(NonBlankText).min(2),
  answer: z.number().int().nonnegative(),
}).refine(({ options, answer }) => answer < options.length && new Set(options.map((option) => option.trim())).size === options.length, {
  path: ["options"],
  message: "概念理解题需要唯一选项和有效答案",
});

export const StarterConceptLessonSchema = z.strictObject({
  concept: ConceptSchema,
  body: z.strictObject({ id: NonBlankText, text: NonBlankText, examples: References.min(1) }),
  checks: z.array(StarterConceptCheckSchema).max(2),
  lessons: References.min(1),
});

export const StarterTextReadingSchema = z.strictObject({
  id: NonBlankText,
  title: NonBlankText,
  afterLesson: NonBlankText,
  lines: z.array(z.strictObject({
    id: NonBlankText,
    speaker: NonBlankText,
    text: NonBlankText,
    reading: NonBlankText,
    zh: NonBlankText,
  })).min(1),
  review: z.strictObject({
    status: z.literal("approved"),
    source: NonBlankText,
    version: z.string().regex(/^[a-f0-9]{16}$/u),
  }),
});

const HiraganaText = z.string().regex(/^[ぁ-ゖ]+$/u);
const RomajiWord = z.string().regex(/^[a-z]+$/u);

export const KanaParticleNoteSchema = z.strictObject({
  kanaId: NonBlankText,
  grammarId: NonBlankText,
  particleReading: RomajiWord,
  role: NonBlankText,
  word: z.strictObject({ kana: HiraganaText, romaji: RomajiWord, meaning: NonBlankText }),
  exampleId: NonBlankText,
  exampleReading: z.string().regex(/^[a-z]+(?: [a-z]+)*$/u),
  reminder: NonBlankText.optional(),
});

const KanaConceptLine = z.array(z.union([
  NonBlankText,
  z.strictObject({ ja: NonBlankText }),
  z.strictObject({ key: NonBlankText }),
])).min(1);

export const KanaConceptLessonSchema = z.strictObject({
  concept: ConceptSchema,
  body: z.strictObject({
    id: NonBlankText,
    prompt: z.string().regex(/^[ぁ-ゖ]$/u),
    title: KanaConceptLine,
    paragraphs: z.array(KanaConceptLine).min(1),
    retryHint: NonBlankText,
  }),
  check: z.strictObject({ id: NonBlankText, pairs: References.min(1) }),
});

export const VocabularySkeletonSchema = z.strictObject({
  form: NonBlankText,
  readings: z.array(NonBlankText).min(1),
  levels: Levels,
});

export const GrammarSkeletonSchema = z.strictObject({
  id: NonBlankText,
  pattern: NonBlankText,
  levels: Levels,
  sample_ids: References,
});

const KanaDiscriminationOption = z.strictObject({
  kana: HiraganaText,
  text: NonBlankText,
  meaning: NonBlankText.optional(),
  vocabularyForm: NonBlankText.optional(),
  audio: NonBlankText.optional(),
});

export const KanaDiscriminationSchema = z.strictObject({
  id: NonBlankText,
  contrast: z.enum(["voicing", "vowel_length", "gemination"]),
  options: z.tuple([KanaDiscriminationOption, KanaDiscriminationOption]),
}).refine(({ options: [first, second] }) => first.kana !== second.kana, {
  path: ["options"],
  message: "辨音题的两个选项必须使用不同假名",
});

export type KnowledgePoint = z.infer<typeof KnowledgePointSchema>;
export type MasteryDimension = z.infer<typeof MasteryDimensionSchema>;
export type Material = z.infer<typeof MaterialSchema>;
export type StarterLesson = z.infer<typeof StarterLessonSchema>;
export type Explanation = z.infer<typeof ExplanationSchema>;
export type Concept = z.infer<typeof ConceptSchema>;
export type StarterConceptLesson = z.infer<typeof StarterConceptLessonSchema>;
export type StarterTextReading = z.infer<typeof StarterTextReadingSchema>;
export type KanaParticleNote = z.infer<typeof KanaParticleNoteSchema>;
export type KanaConceptLesson = z.infer<typeof KanaConceptLessonSchema>;
export type VocabularySkeleton = z.infer<typeof VocabularySkeletonSchema>;
export type GrammarSkeleton = z.infer<typeof GrammarSkeletonSchema>;
export type KanaDiscrimination = z.infer<typeof KanaDiscriminationSchema>;
