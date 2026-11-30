import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import {
  ExplanationSchema,
  GrammarSkeletonSchema,
  KanaDiscriminationSchema,
  KnowledgePointSchema,
  MaterialSchema,
  StarterLessonSchema,
  VocabularySkeletonSchema,
  type Explanation,
  type GrammarSkeleton,
  type KanaDiscrimination,
  type KnowledgePoint,
  type Material,
  type StarterLesson,
  type VocabularySkeleton,
} from "../domain/content.ts";

export interface ContentCatalog {
  knowledgePoints: KnowledgePoint[];
  materials: Material[];
  starterLessons: StarterLesson[];
  explanations: Explanation[];
  vocabularySkeleton: VocabularySkeleton[];
  grammarSkeleton: GrammarSkeleton[];
  kanaDiscrimination: KanaDiscrimination[];
}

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

function checkStarterLessons(lessons: StarterLesson[], materials: ReadonlyMap<string, Material>, items: KnowledgePoint[]) {
  const starterItems = new Map(items.filter((item) =>
    (item.type === "word" || item.type === "grammar") && item.levels.includes("N5"))
    .map((item) => [item.id, item]));
  const introduced = new Set<string>();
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
  for (const { id, dialogue, targets, dictation, substitution } of lessons) {
    if (new Set(dialogue).size !== dialogue.length) throw new Error(`${id} 对话句重复`);
    if (!dialogue.includes(dictation)) throw new Error(`${id} 听写句必须来自本课对话`);
    if (dialogue.includes(substitution)) throw new Error(`${id} 替换练习必须有独立语料`);
    if (new Set(targets).size !== targets.length) throw new Error(`${id} 目标知识点重复`);

    const dialogueItems = new Set(dialogue.flatMap((sentence) => starterSentence(sentence, id).items));
    for (const target of targets) {
      if (!dialogueItems.has(target)) throw new Error(`${id} 本课对话缺少目标知识点 ${target}`);
    }
    for (const item of dialogueItems) introduced.add(item);
    for (const item of starterSentence(substitution, id).items) {
      if (!introduced.has(item)) throw new Error(`${id} 替换练习使用了尚未出现的知识点 ${item}`);
    }
  }
}

export function checkContentReferences(catalog: ContentCatalog): void {
  const { knowledgePoints, materials, starterLessons, explanations, vocabularySkeleton, grammarSkeleton, kanaDiscrimination } = catalog;
  const knowledgeIndex = indexUnique(knowledgePoints, ({ id }) => id, "知识点");
  const materialIndex = indexUnique(materials, ({ id }) => id, "语料");
  const explanationIndex = indexUnique(explanations, ({ id }) => id, "讲解");
  indexUnique(vocabularySkeleton, ({ form }) => form, "骨架词形");
  indexUnique(grammarSkeleton, ({ id }) => id, "参考句型");
  indexUnique(kanaDiscrimination, ({ id }) => id, "辨音题组");

  const kanjiReadings = new Map(knowledgePoints
    .filter((item) => item.type === "kanji_reading")
    .map((item) => [item.id, item]));
  const grammar = new Map(knowledgePoints
    .filter((item) => item.type === "grammar")
    .map((item) => [item.id, item]));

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

  for (const material of materials) {
    requireReferences(material.items, knowledgeIndex, "知识点", `${material.id}.items`);
  }
  checkStarterLessons(starterLessons, materialIndex, knowledgePoints);

  for (const explanation of explanations) {
    requireReferences(explanation.examples, materialIndex, "语料", `${explanation.id}.examples`);
    requireReferences(explanation.contrasts.map(({ item }) => item), knowledgeIndex, "知识点", `${explanation.id}.contrasts`);
  }
}

export function loadContent(): ContentCatalog {
  const catalog = {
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
    explanations: [
      ...readContentList("n5-word-explanations.json", ExplanationSchema),
      ...readContentList("n5-grammar-explanations.json", ExplanationSchema),
    ],
    vocabularySkeleton: readContentList("n5-vocabulary-skeleton.json", VocabularySkeletonSchema),
    grammarSkeleton: readContentList("n5-grammar-skeleton.json", GrammarSkeletonSchema),
    kanaDiscrimination: readContentList("kana-discrimination.json", KanaDiscriminationSchema),
  };
  checkContentReferences(catalog);
  return catalog;
}
