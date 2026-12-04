import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import {
  ExplanationSchema,
  GrammarSkeletonSchema,
  KanaConceptLessonSchema,
  KanaDiscriminationSchema,
  KanaParticleNoteSchema,
  KnowledgePointSchema,
  MaterialSchema,
  StarterConceptLessonSchema,
  StarterLessonSchema,
  StarterTextReadingSchema,
  VocabularySkeletonSchema,
  type Explanation,
  type GrammarSkeleton,
  type KanaConceptLesson,
  type KanaDiscrimination,
  type KanaParticleNote,
  type KnowledgePoint,
  type Material,
  type StarterConceptLesson,
  type StarterLesson,
  type StarterTextReading,
  type VocabularySkeleton,
} from "../domain/content.ts";
import { NonBlankText } from "../domain/fields.ts";
import { bindMountedListeningPreparation } from "./fixed-listening-preparation.ts";
import { bindMountedStarterContent, mountedN5Manifest, readMountedN5Text, type N5ReviewedTextKind } from "./n5-mounted-content.ts";
import { checkReviewedLegacyAudioBindings } from "./n5-reviewed-examples.ts";
import { bindMountedReviewedGrammar } from "./n5-reviewed-grammar.ts";
import { bindReviewedN5Reference, ReviewedN5ReferenceSchema, type ReviewedN5Reference } from "./n5-reviewed-reference.ts";
import { bindMountedN5Vocabulary } from "./n5-reviewed-vocabulary.ts";
import { readN5TeachingSnapshot } from "./n5-teaching-db.ts";
import { resolveContentScope, studyContentForScope } from "./release-scope.ts";

const VocabularyAudioSchema = z.strictObject({
  form: NonBlankText,
  reading: NonBlankText,
  items: z.array(NonBlankText),
  audio: z.string().regex(/^audio\/(?:n5\/w-[a-z0-9][a-z0-9._-]*|n5review\/[a-f0-9]{64})\.mp3$/u),
});

export interface ContentCatalog {
  knowledgePoints: KnowledgePoint[];
  materials: Material[];
  starterLessons: StarterLesson[];
  starterConcepts: StarterConceptLesson[];
  starterTextReadings: StarterTextReading[];
  explanations: Explanation[];
  vocabularyAudio: z.output<typeof VocabularyAudioSchema>[];
  vocabularySkeleton: VocabularySkeleton[];
  grammarSkeleton: GrammarSkeleton[];
  kanaDiscrimination: KanaDiscrimination[];
  kanaParticleNotes: KanaParticleNote[];
  kanaConcepts: KanaConceptLesson[];
  n5Reference?: ReviewedN5Reference;
}

const teachingCatalogSchema = z.strictObject({
  knowledgePoints: z.array(KnowledgePointSchema),
  materials: z.array(MaterialSchema),
  starterLessons: z.array(StarterLessonSchema),
  starterConcepts: z.array(StarterConceptLessonSchema),
  starterTextReadings: z.array(StarterTextReadingSchema),
  explanations: z.array(ExplanationSchema),
  vocabularyAudio: z.array(VocabularyAudioSchema),
  vocabularySkeleton: z.array(VocabularySkeletonSchema),
  grammarSkeleton: z.array(GrammarSkeletonSchema),
  kanaDiscrimination: z.array(KanaDiscriminationSchema),
  kanaParticleNotes: z.array(KanaParticleNoteSchema),
  kanaConcepts: z.array(KanaConceptLessonSchema),
  n5Reference: ReviewedN5ReferenceSchema.optional(),
});

function readContentList<Schema extends z.ZodType>(file: string, schema: Schema): z.output<Schema>[] {
  try {
    const data: unknown = JSON.parse(readFileSync(resolve("content", file), "utf8"));
    return z.array(schema).parse(data);
  } catch (cause) {
    throw new Error(`无法读取或校验内容文件 ${file}`, { cause });
  }
}

function indexUnique<RecordType>(records: readonly RecordType[], keyOf: (record: RecordType) => string, label: string) {
  const index = new Map<string, RecordType>();
  for (const record of records) {
    const key = keyOf(record);
    if (index.has(key)) {
      throw new Error(`重复的${label} ${key}`);
    }
    index.set(key, record);
  }
  return index;
}

function requireReferences(ids: readonly string[], index: ReadonlyMap<string, unknown>, label: string, field: string) {
  for (const id of ids) {
    if (!index.has(id)) {
      throw new Error(`${field} 找不到${label} ${id}`);
    }
  }
}

function checkPrerequisiteGraph(knowledgePoints: ReadonlyMap<string, KnowledgePoint>) {
  const settled = new Set<string>();
  const path = new Set<string>();
  function visit(id: string) {
    if (settled.has(id)) return;
    if (path.has(id)) throw new Error("知识点前置关系存在循环 " + [...path, id].join(" → "));
    path.add(id);
    for (const prereq of knowledgePoints.get(id)!.relations.prereq) visit(prereq);
    path.delete(id);
    settled.add(id);
  }
  for (const id of knowledgePoints.keys()) visit(id);
}

function checkVocabularyAudio(catalog: ContentCatalog, knowledge: ReadonlyMap<string, KnowledgePoint>) {
  indexUnique(catalog.vocabularyAudio, ({ form, reading }) => JSON.stringify([form, reading]), "词形与读音录音");
  const bindings = new Set<string>();
  for (const { form, reading, items } of catalog.vocabularyAudio) {
    for (const id of items) {
      const word = knowledge.get(id);
      if (word?.type !== "word") throw new Error("词汇音频找不到词汇 " + id);
      if (word.form !== form || word.reading !== reading) throw new Error("词汇音频与词形或读音不符 " + id);
      if (bindings.has(id)) throw new Error("重复的词汇音频绑定 " + id);
      bindings.add(id);
    }
  }
}

function checkStarterLessons(lessons: StarterLesson[], materials: ReadonlyMap<string, Material>, items: KnowledgePoint[]) {
  const starterItems = new Map(items.filter((item) =>
    (item.type === "word" || item.type === "grammar") && item.levels.includes("N5"))
    .map((item) => [item.id, item]));
  const introduced = new Set<string>();
  const taughtWords = new Set<string>();
  const katakana = /\p{Script=Katakana}/u;

  function starterSentence(id: string, lesson: string) {
    const material = materials.get(id);
    if (!material) throw new Error(`${lesson} 找不到语料 ${id}`);
    if (material.kind !== "sentence" || material.source !== "curated") {
      throw new Error(`${lesson} 起步期语料 ${id} 必须是固定短句`);
    }
    if (katakana.test(material.text.normalize("NFKC"))) throw new Error(`${id} 含片假名`);
    const reading = material.reading.normalize("NFKC");
    if (!/^[\p{Script=Hiragana}ー、。!?\s]+$/u.test(reading) || !/\p{Script=Hiragana}/u.test(reading)) {
      throw new Error(`${id} 的假名读音须用平假名标写`);
    }
    for (const itemId of material.items) {
      const item = starterItems.get(itemId);
      if (!item) throw new Error(`${id} 找不到 N5 词汇或语法 ${itemId}`);
      if (item.type === "word" && katakana.test(item.form.normalize("NFKC"))) {
        throw new Error(`${id} 引用了片假名词 ${itemId}`);
      }
    }
    return material;
  }

  indexUnique(lessons, ({ id }) => id, "起步期课程");
  for (const { id, dialogue, targets, readingPrompts, productionPrompts, grammarReview = [], dictation, substitution } of lessons) {
    if (new Set(dialogue).size !== dialogue.length) throw new Error(`${id} 对话句重复`);
    if (!dialogue.includes(dictation)) throw new Error(`${id} 听写句必须来自本课对话`);
    if (dialogue.includes(substitution)) throw new Error(`${id} 替换练习必须有独立语料`);
    if (new Set(targets).size !== targets.length) throw new Error(`${id} 目标知识点重复`);

    const dialogueItems = new Set(dialogue.flatMap((sentence) => starterSentence(sentence, id).items));
    for (const target of targets) {
      if (!dialogueItems.has(target)) throw new Error(`${id} 本课对话缺少目标知识点 ${target}`);
    }
    for (const target of new Set([...Object.keys(readingPrompts ?? {}), ...Object.keys(productionPrompts ?? {})])) {
      if (!targets.includes(target) || starterItems.get(target)?.type !== "word" || taughtWords.has(target)) {
        throw new Error(`${id} 的词汇提示必须对应本课首次教学的词 ${target}`);
      }
    }
    indexUnique(grammarReview, ({ item, dimension }) => `${item}:${dimension}`, `${id} 语法复习题`);
    for (const review of grammarReview) {
      if (!targets.includes(review.item) || starterItems.get(review.item)?.type !== "grammar") {
        throw new Error(`${id} 的语法复习必须对应本课语法 ${review.item}`);
      }
      if (review.dimension === "产出" &&
          (![...dialogue, substitution].includes(review.material) || !materials.get(review.material)?.items.includes(review.item))) {
        throw new Error(`${id} 的语法产出必须使用包含目标语法的本课语料 ${review.material}`);
      }
    }
    for (const target of targets) if (starterItems.get(target)?.type === "word") taughtWords.add(target);
    for (const item of dialogueItems) introduced.add(item);
    for (const item of starterSentence(substitution, id).items) {
      if (!introduced.has(item)) throw new Error(`${id} 替换练习使用了尚未出现的知识点 ${item}`);
    }
  }
}

function checkStarterConcepts(catalog: ContentCatalog, materials: ReadonlyMap<string, Material>) {
  const { starterConcepts, starterLessons, knowledgePoints } = catalog;
  const lessonIndex = new Map(starterLessons.map(({ id }, index) => [id, index]));
  const words = new Set(knowledgePoints.filter(({ type }) => type === "word").map(({ id }) => id));

  for (const { concept, body, checks, lessons } of starterConcepts) {
    const { id, body_id, applies_to, trigger } = concept;
    if (body_id !== body.id) throw new Error(`${id} 找不到起步概念讲解 ${body_id}`);
    if ((concept.kind === "trivia" ? checks.length > 0 : checks.length === 0) ||
        concept.check.length !== checks.length || concept.check.some((check, index) => check !== checks[index].id)) {
      throw new Error(`${id} 的概念理解题与引用不一致`);
    }
    indexUnique(lessons, (lesson) => lesson, `${id} 开放课次`);
    indexUnique(body.examples, (example) => example, `${id} 例句`);
    indexUnique(applies_to, (item) => item, `${id} 适用知识点`);
    requireReferences(lessons, lessonIndex, "起步课", `${id}.lessons`);
    requireReferences(body.examples, materials, "语料", `${id}.examples`);
    const firstLesson = Math.min(...lessons.map((lesson) => lessonIndex.get(lesson)!));
    const taught = starterLessons.slice(0, firstLesson + 1);
    const examples = new Set(taught.flatMap(({ dialogue, substitution }, index) =>
      index === firstLesson ? dialogue : [...dialogue, substitution]));
    const targets = new Set(taught.flatMap(({ targets }) => targets));
    if (body.examples.some((example) => !examples.has(example))) throw new Error(`${id} 的例句尚未学习`);
    if (applies_to.some((item) => !targets.has(item))) throw new Error(`${id} 的适用知识点尚未学习`);
    if (trigger.mode === "after_examples") {
      const grammarReviewed = new Set(taught.flatMap(({ grammarReview = [] }) => grammarReview.map(({ item }) => item)));
      const reachable = applies_to.filter((item) => words.has(item) || grammarReviewed.has(item));
      if (trigger.min_mastered > reachable.length) throw new Error(`${id} 的触发门槛不可达到`);
    }
  }
}

export function checkContentReferences(catalog: ContentCatalog): void {
  const { knowledgePoints, materials, starterLessons, starterConcepts, starterTextReadings, explanations, vocabularySkeleton, grammarSkeleton,
    kanaDiscrimination, kanaParticleNotes, kanaConcepts } = catalog;
  const knowledgeIndex = indexUnique(knowledgePoints, ({ id }) => id, "知识点");
  const materialIndex = indexUnique(materials, ({ id }) => id, "语料");
  const explanationIndex = indexUnique(explanations, ({ id }) => id, "讲解");
  indexUnique(vocabularySkeleton, ({ form }) => form, "骨架词形");
  indexUnique(grammarSkeleton, ({ id }) => id, "参考句型");
  const contrastIndex = indexUnique(kanaDiscrimination, ({ id }) => id, "辨音题组");

  const kanjiReadings = new Map(knowledgePoints
    .filter((item) => item.type === "kanji_reading")
    .map((item) => [item.id, item]));
  const grammar = new Map(knowledgePoints
    .filter((item) => item.type === "grammar")
    .map((item) => [item.id, item]));
  const hiragana = new Map(knowledgePoints.filter((item) => item.type === "kana")
    .filter(({ form }) => /^[ぁ-ゖ]$/u.test(form)).map((item) => [item.id, item]));

  indexUnique(kanaParticleNotes, ({ kanaId }) => kanaId, "假名读音专栏");
  for (const { kanaId, grammarId, particleReading, word, exampleId, exampleReading } of kanaParticleNotes) {
    const kana = hiragana.get(kanaId);
    if (!kana) throw new Error(`${kanaId} 找不到平假名 ${kanaId}`);
    if (!grammar.get(grammarId)?.pattern.includes(kana.form)) {
      throw new Error(`${kanaId} 找不到对应的助词语法 ${grammarId}`);
    }
    if (!word.kana.startsWith(kana.form) || !word.romaji.startsWith(kana.reading)) {
      throw new Error(`${kanaId} 专栏例词需要使用普通读法`);
    }
    const example = materialIndex.get(exampleId);
    if (example?.kind !== "sentence" || example.source !== "curated") {
      throw new Error(`${kanaId} 找不到固定短句 ${exampleId}`);
    }
    if (!example.items.includes(grammarId) || !example.reading.includes(kana.form) ||
      !exampleReading.split(" ").includes(particleReading) || kana.reading === particleReading) {
      throw new Error(`${kanaId} 的例句 ${exampleId} 没有使用对应的助词读法 ${grammarId}`);
    }
  }

  indexUnique([...kanaConcepts, ...starterConcepts], ({ concept }) => concept.id, "概念");
  indexUnique([...kanaConcepts, ...starterConcepts], ({ body }) => body.id, "概念讲解");
  indexUnique([...kanaConcepts.map(({ check }) => check), ...starterConcepts.flatMap(({ checks }) => checks)],
    ({ id }) => id, "概念理解题");
  const conceptPairs = new Set<string>();
  for (const { concept, body, check } of kanaConcepts) {
    if (concept.body_id !== body.id) throw new Error(`${concept.id} 找不到假名概念讲解 ${concept.body_id}`);
    if (concept.check.length !== 1 || concept.check[0] !== check.id) {
      throw new Error(`${concept.id} 需要对应的一道假名概念理解题 ${check.id}`);
    }
    requireReferences(concept.applies_to, hiragana, "平假名", `${concept.id}.applies_to`);
    requireReferences(check.pairs, contrastIndex, "辨音题组", `${check.id}.pairs`);
    const kanaForms = new Set(concept.applies_to.map((id) => hiragana.get(id)!.form));
    if (concept.applies_to.length !== kanaForms.size ||
      (concept.trigger.mode === "after_examples" && concept.trigger.min_mastered > kanaForms.size)) {
      throw new Error(`${concept.id} 的适用假名重复或触发门槛不可达到`);
    }
    for (const pairId of check.pairs) {
      if (conceptPairs.has(pairId)) throw new Error(`重复的假名概念词对 ${pairId}`);
      conceptPairs.add(pairId);
      const { options } = contrastIndex.get(pairId)!;
      if (options.some(({ meaning, audio }) => !meaning || !audio)) {
        throw new Error(`${pairId} 概念词对的选项需要词义和音频`);
      }
      if (!options.some(({ kana }) => kana.includes(body.prompt)) ||
        options.some(({ kana }) => [...kana].some((form) => form !== body.prompt && !kanaForms.has(form)))) {
        throw new Error(`${pairId} 与 ${concept.id} 的提示假名或适用范围不匹配`);
      }
    }
  }

  for (const reference of grammarSkeleton) {
    requireReferences(reference.sample_ids, grammar, "语法知识点", `${reference.id}.sample_ids`);
  }

  for (const item of knowledgePoints) {
    requireReferences(item.relations.prereq, knowledgeIndex, "知识点", `${item.id}.relations.prereq`);
    requireReferences(item.relations.confusable, knowledgeIndex, "知识点", `${item.id}.relations.confusable`);
    requireReferences(item.relations.composed_of ?? [], kanjiReadings, "汉字读音", `${item.id}.relations.composed_of`);
    if (item.explanation_id) {
      requireReferences([item.explanation_id], explanationIndex, "讲解", `${item.id}.explanation_id`);
    }
  }
  checkPrerequisiteGraph(knowledgeIndex);
  checkVocabularyAudio(catalog, knowledgeIndex);

  for (const material of materials) {
    requireReferences(material.items, knowledgeIndex, "知识点", `${material.id}.items`);
    if (material.review.status === "approved" && !material.review.reviewers.length) {
      throw new Error("已审语料缺少复核人 " + material.id);
    }
    if (material.audio && !/^audio\/[a-z0-9]+\/[a-z0-9][a-z0-9._-]*\.mp3$/u.test(material.audio)) {
      throw new Error("语料录音路径格式错误 " + material.id);
    }
  }
  checkStarterLessons(starterLessons, materialIndex, knowledgePoints);
  checkStarterConcepts(catalog, materialIndex);
  const lessonIndex = new Map(starterLessons.map((lesson) => [lesson.id, lesson]));
  indexUnique(starterTextReadings, ({ id }) => id, "补充阅读");
  indexUnique(starterTextReadings.flatMap(({ lines }) => lines), ({ id }) => id, "补充阅读语句");
  for (const { id, afterLesson } of starterTextReadings) {
    requireReferences([afterLesson], lessonIndex, "起步课", id);
  }

  for (const explanation of explanations) {
    requireReferences(explanation.examples, materialIndex, "语料", `${explanation.id}.examples`);
    requireReferences(explanation.contrasts.map(({ item }) => item), knowledgeIndex, "知识点", `${explanation.id}.contrasts`);
  }
}

function baseCatalog(): ContentCatalog {
  return {
    knowledgePoints: [
      ...readContentList("kana.json", KnowledgePointSchema),
      ...readContentList("n5-words.json", KnowledgePointSchema),
      ...readContentList("n5-grammar.json", KnowledgePointSchema),
    ],
    materials: [
      ...readContentList("n5-word-materials.json", MaterialSchema),
      ...readContentList("n5-grammar-materials.json", MaterialSchema),
      ...readContentList("starter-materials.json", MaterialSchema),
    ],
    starterLessons: readContentList("starter-lessons.json", StarterLessonSchema),
    starterConcepts: readContentList("starter-concepts.json", StarterConceptLessonSchema),
    starterTextReadings: readContentList("starter-text-readings.json", StarterTextReadingSchema),
    explanations: [
      ...readContentList("n5-word-explanations.json", ExplanationSchema),
      ...readContentList("n5-grammar-explanations.json", ExplanationSchema),
    ],
    vocabularyAudio: readContentList("audio/n5/vocabulary.json", VocabularyAudioSchema),
    vocabularySkeleton: readContentList("n5-vocabulary-skeleton.json", VocabularySkeletonSchema),
    grammarSkeleton: readContentList("n5-grammar-skeleton.json", GrammarSkeletonSchema),
    kanaDiscrimination: readContentList("kana-discrimination.json", KanaDiscriminationSchema),
    kanaParticleNotes: readContentList("kana-particle-notes.json", KanaParticleNoteSchema),
    kanaConcepts: readContentList("kana-concepts.json", KanaConceptLessonSchema),
  };
}

function mountedStarterCatalog(directory: string) {
  const continuation: unknown = JSON.parse(readFileSync(resolve("content", "n5-starter-continuation.json"), "utf8"));
  const catalog = bindMountedListeningPreparation(bindMountedStarterContent(baseCatalog(), continuation, directory), directory);
  catalog.starterConcepts.push(...readContentList("n5-starter-concepts.json", StarterConceptLessonSchema));
  return catalog;
}

export function readN5TeachingCatalog(directory: string): ContentCatalog | null {
  const manifest = mountedN5Manifest(directory);
  const database = new DatabaseSync(join(directory, manifest.database.file), { readOnly: true });
  try {
    const saved = readN5TeachingSnapshot(database, { text: manifest.textBatch.version, audio: manifest.audioBatch.version });
    if (!saved) return null;
    const catalog = teachingCatalogSchema.parse(saved);
    checkContentReferences(catalog);
    checkReviewedLegacyAudioBindings(catalog.materials);
    return catalog;
  } finally {
    database.close();
  }
}

export function buildN5TeachingCatalog(directory: string) {
  const vocabulary = bindMountedN5Vocabulary(mountedStarterCatalog(directory), directory);
  const grammar = bindMountedReviewedGrammar(vocabulary, directory);
  const catalog = teachingCatalogSchema.parse(studyContentForScope(bindReviewedN5Reference(grammar, directory), "trial"));
  checkContentReferences(catalog);

  const ids = (rows: readonly { id: string }[]) => new Set(rows.map(({ id }) => id));
  const { knowledgePoints, n5Reference } = catalog;
  if (!n5Reference) throw new Error("正式 N5 教学目录缺少已审参考内容");
  const byKind = {
    vocabulary: ids(knowledgePoints.filter(({ type }) => type === "word")),
    grammar: ids(knowledgePoints.filter(({ type }) => type === "grammar")),
    kanji: ids(knowledgePoints.filter(({ type }) => type === "kanji_reading")),
    concept: ids(n5Reference.concepts),
    material: ids(n5Reference.materials),
    quantity: ids(n5Reference.quantities),
    starter: ids(catalog.starterLessons),
  } satisfies Record<N5ReviewedTextKind, ReadonlySet<string>>;
  const coverage: Record<string, number> = {};
  for (const kind of Object.keys(byKind) as N5ReviewedTextKind[]) {
    const source = readMountedN5Text(directory, kind);
    const missing = [...source.keys()].filter((id) => !byKind[kind].has(id));
    if (missing.length) throw new Error(`正式 N5 教学目录未收录 ${kind} ${missing.join("、")}`);
    coverage[kind] = source.size;
  }
  const { textBatch } = mountedN5Manifest(directory);
  if (Object.values(coverage).reduce((sum, count) => sum + count, 0) !== textBatch.records) {
    throw new Error("正式 N5 教学目录的覆盖数与已审批次不符");
  }
  return { catalog, coverage };
}

export function loadContent(): ContentCatalog {
  const directory = process.env.CURVE_N5_CONTENT_DIR;
  if (directory && resolveContentScope() === "trial") {
    const prepared = readN5TeachingCatalog(directory);
    if (prepared) return prepared;
  }
  const catalog = directory && resolveContentScope() === "trial" ? mountedStarterCatalog(directory) : baseCatalog();
  checkContentReferences(catalog);
  return catalog;
}
