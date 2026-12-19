import { z } from "zod";
import type { KnowledgePoint, MasteryDimension, Material } from "../domain/content.ts";
import { NonBlankText } from "../domain/fields.ts";
import type { ContentCatalog } from "./load.ts";
import { readMountedFixedListening } from "./fixed-listening.ts";
import { readMountedN5Text } from "./n5-mounted-content.ts";
import { productionCue } from "./n5-production-cues.ts";
import { kanjiContexts, practiceExample, standaloneReadingPrompt } from "./n5-reading-contexts.ts";
import { readMountedN5GrammarRecords, readMountedN5KanjiRecords } from "./n5-reviewed-grammar.ts";
import { reviewedContentDigest } from "./reviewed-content-db.ts";

type UnitType = Exclude<KnowledgePoint["type"], "kana">;
type Word = Extract<KnowledgePoint, { type: "word" }>;
type Kanji = Extract<KnowledgePoint, { type: "kanji_reading" }>;
type ReviewedGrammar = ReturnType<typeof readMountedN5GrammarRecords>[number]["content"]["item"]["exercise"];
type KanjiExamples = { examples: { form: string; reading: string }[] };
type ReviewedInputs = {
  grammar?: ReadonlyMap<string, ReviewedGrammar>;
  kanji?: ReadonlyMap<string, KanjiExamples>;
  vocabulary?: ReadonlyMap<string, string[]>;
  priority?: readonly string[];
};

export type N5StudyExample = { text: string; reading: string; translation: string; audio?: string };
export type N5StudyCheck = {
  kind: "choice" | "input";
  prompt: string;
  hint?: string;
  options?: string[];
  accepted: string[];
  answerMode: "exact" | "kana" | "japanese";
};
export type N5StudyQuestion = N5StudyCheck & { dimension: MasteryDimension; audio?: string };
export type N5StudyUnit = {
  id: string;
  title: string;
  type: UnitType;
  reading?: string;
  meaning?: string;
  audio?: string;
  explanation: string;
  examples: N5StudyExample[];
  prerequisites: string[];
  questions: N5StudyQuestion[];
  requiresKatakana?: boolean;
};
export type N5StudyResource = {
  id: string;
  type: "concept" | "quantity";
  title: string;
  body: string;
  examples: N5StudyExample[];
  prerequisites: string[];
  minimumPrerequisites: number;
  checks: N5StudyCheck[];
};

const reviewedWord = z.object({ review: z.object({ status: z.literal("approved") }),
  content: z.object({ id: NonBlankText, answers: z.array(NonBlankText).min(1) }) });
const kana = (value: string) => value.normalize("NFKC").replace(/[ァ-ヶ]/gu, (letter) => String.fromCharCode(letter.charCodeAt(0) - 96));
const unique = (values: Iterable<string>) => [...new Set(values)];
const wordReadings = ({ reading, alternate_readings }: Word) => unique([reading, ...alternate_readings ?? []].map(kana));
const exampleFrom = ({ text, reading, zh, audio }: Pick<Material, "text" | "reading" | "zh" | "audio">): N5StudyExample =>
  ({ text, reading, translation: zh, ...(audio && { audio }) });

function indexMany<T>(values: readonly T[], keys: (entry: T) => readonly string[]) {
  const index = new Map<string, T[]>();
  for (const value of values) for (const key of keys(value)) {
    const items = index.get(key) ?? [];
    items.push(value);
    index.set(key, items);
  }
  return index;
}

function takeOptions(answer: string, candidates: Iterable<string>) {
  const alternatives = unique(candidates).filter((label) => label !== answer).slice(0, 3);
  return alternatives.length ? [answer, ...alternatives] : [];
}

function disjointSenses(a: string, b: string) {
  const parts = (value: string) => value.split(/[，、；／\/（）]/u).filter((term) => term.trim().length > 1);
  return a !== b && !parts(a).some((left) => parts(b).some((right) => left.includes(right) || right.includes(left)));
}

function buildWordQuestions(word: Word, position: number, vocabulary: readonly Word[], byReading: ReadonlyMap<string, Word[]>,
  byForm: ReadonlyMap<string, Word[]>, bySense: ReadonlyMap<string, Word[]>, writing: readonly string[],
  audio: string | undefined, context: Material | undefined) {
  const { form, reading, sense } = word;
  const example = context && practiceExample(word.id, form, context.text);
  const readings = wordReadings(word);
  const exactSiblings = byForm.get(form) ?? [];
  const needsReadingCue = exactSiblings.some((other) => wordReadings(other).some((value) => !readings.includes(value)));
  const rivals = new Set(readings.flatMap((value) => byReading.get(value) ?? []).filter(({ sense: other }) => other !== sense));
  const neighbours = [...vocabulary.slice(position + 1), ...vocabulary.slice(0, position)];
  const options = rivals.size ? [] : takeOptions(sense, neighbours.filter((other) =>
    !exactSiblings.includes(other) && disjointSenses(sense, other.sense)).map(({ sense }) => sense));
  const otherPronunciations = (bySense.get(sense) ?? []).filter((other) => other.id !== word.id).flatMap(wordReadings);
  const firstDifferent = [...reading].findIndex((_, index) => {
    const prefix = kana(reading.slice(0, index + 1));
    return !otherPronunciations.some((value) => value.startsWith(prefix));
  });
  const cue = otherPronunciations.length && firstDifferent >= 0 && reading.length > firstDifferent + 1 ?
    `读音以「${reading.slice(0, firstDifferent + 1)}」开头。` : undefined;
  const questions: N5StudyQuestion[] = [];
  if (options.length) {
    questions.push({ dimension: "知义", kind: "choice", prompt: `「${reading}」是什么意思？`,
      options, accepted: [sense], answerMode: "exact" });
  }
  if (/\p{Script=Han}/u.test(form)) {
    const prompt = example ? `「${example}」中这一词怎么读？请写出「${form}」的假名。` : standaloneReadingPrompt(word.id, form);
    questions.push({ dimension: "读音", kind: "input", prompt,
      ...(needsReadingCue && { hint: sense }), accepted: readings, answerMode: "kana" });
  }
  if (audio && options.length) {
    questions.push({ dimension: "听辨", kind: "choice", prompt: "选择刚刚听到的词的意思。", audio,
      options, accepted: [sense], answerMode: "exact" });
  }
  const label = productionCue(word.id, sense);
  const instruction = word.id === "w.半.1" || word.id === "w.所.1" || word.id === "w.家.1"
    ? `用本课表示「${label}」的词填空，只写一个汉字或其假名。`
    : `只填写表示「${label}」的词。`;
  const production = example ? instruction + example.replace(form, "（　　）") :
    `回忆本词卡中表示「${label}」的日语词汇。`;
  // In these compounds use the reading taught by the card, not the standalone numeral's alternatives.
  const contextualNumber = (form === "四" && example?.includes("四月"))
    || (form === "七" && example?.includes("七時"))
    || (form === "九" && example?.includes("九人"));
  const accepted = contextualNumber ? [form, ...readings] : unique([form, ...readings, ...writing]);
  questions.push({ dimension: "产出", kind: "input", prompt: production,
    ...(cue && { hint: cue }), accepted, answerMode: "japanese" });
  return questions;
}

function buildKanjiQuestion(item: Kanji, links: readonly { form: string; reading: string }[],
  readingsAt: ReadonlyMap<string, string[]>, materials: readonly N5StudyExample[]): N5StudyQuestion {
  const { id, form, reading } = item;
  const link = links.find((example) => (readingsAt.get(JSON.stringify([form, example.form]))?.length ?? 0) === 1);
  const example = kanjiContexts.get(id) ?? link?.form;
  let prompt = example && example !== form ? `「${example}」中的「${form}」怎么读？` : standaloneReadingPrompt(id, form);
  // An identical written example can use two legitimate readings. Identify the occurrence or register.
  if (!link) {
    if (id === "kr.何.なに") {
      const sentence = materials.find(({ text }) => text.includes("何を"));
      if (!sentence) throw new Error("N5 汉字读音缺少已审语境 " + id);
      prompt = `「${sentence.text}」中的「何」怎么读？`;
    }
    if (id === "kr.時.とき") prompt = "「時々」里的第一个字「時」怎么读？";
    if (id === "kr.時.どき") prompt = "「時々」里的重叠符号「々」怎么读？";
    if (id === "kr.私.わたし") prompt = "日常自称时，「私」通常怎么读？";
    if (id === "kr.私.わたくし") prompt = "以郑重的语气自称时，「私」的较正式读法是什么？";
  }
  return { dimension: "读音", kind: "input", prompt, accepted: [reading], answerMode: "kana" };
}

function buildGrammarQuestions(item: Extract<KnowledgePoint, { type: "grammar" }>, exercise: ReviewedGrammar | undefined,
  fallbackMeanings: readonly string[]): N5StudyQuestion[] {
  if (exercise?.kind === "choice") {
    return [{ dimension: "理解", kind: "choice", prompt: exercise.prompt,
      options: exercise.options, accepted: exercise.answers, answerMode: "exact" }];
  }
  if (exercise?.kind === "fill") {
    return [{ dimension: "接续", kind: "input", prompt: exercise.prompt, accepted: exercise.answers, answerMode: "japanese" }];
  }
  const options = takeOptions(item.meaning, fallbackMeanings);
  return [{ dimension: "理解", kind: options.length ? "choice" : "input", prompt: `「${item.pattern}」表示什么？`,
    ...(options.length && { options }), accepted: [item.meaning], answerMode: "exact" }];
}

export function buildN5StudyCurriculum(catalog: ContentCatalog, source: ReviewedInputs = {}): N5StudyUnit[] {
  const points = catalog.knowledgePoints.filter(({ levels }) => levels.includes("N5"));
  const words = points.filter((item): item is Word => item.type === "word");
  const grammar = points.filter((item) => item.type === "grammar");
  const kanji = points.filter((item): item is Kanji => item.type === "kanji_reading");
  const meanings = [...grammar.filter(({ id }) => !source.grammar?.has(id)), ...grammar].map(({ meaning }) => meaning);
  const byForm = indexMany(words, ({ form }) => [form]);
  const byReading = indexMany(words, wordReadings);
  const bySense = indexMany(words, ({ sense }) => [sense]);
  const approved = catalog.materials.filter(({ review }) => review.status === "approved");
  const materials = new Map(approved.map((entry) => [entry.id, entry]));
  const quantityByItem = indexMany(approved.filter(({ id }) => id.startsWith("s.n5.qd.")), ({ items }) => items);
  const explanations = new Map(catalog.explanations.map((entry) => [entry.id, entry]));
  const audioByWord = indexMany(catalog.vocabularyAudio, ({ items }) => items);
  const examplesByWord = indexMany(approved.filter(({ kind }) => kind === "sentence"), ({ items }) => items);
  const hanziReadingsByExample = new Map<string, string[]>();
  for (const { id, form, reading } of kanji) {
    for (const example of source.kanji?.get(id)?.examples ?? []) {
      const key = JSON.stringify([form, example.form]);
      hanziReadingsByExample.set(key, unique([...(hanziReadingsByExample.get(key) ?? []), reading]));
    }
  }
  const contextualMaterials = approved.filter(({ text }) => text.includes("何を")).map(exampleFrom);

  function describe(item: Word | typeof grammar[number] | Kanji) {
    const explanation = item.explanation_id ? explanations.get(item.explanation_id) : undefined;
    const references = unique([...(explanation?.examples ?? []), ...(quantityByItem.get(item.id) ?? []).map(({ id }) => id)]);
    return { id: item.id, prerequisites: item.relations.prereq, explanation: explanation?.body ?? "",
      examples: references.flatMap((id) => { const material = materials.get(id); return material ? [exampleFrom(material)] : []; }) };
  }

  const wordUnits = words.map((word, position): N5StudyUnit => {
    const recordings = unique((audioByWord.get(word.id) ?? []).filter(({ form, reading }) =>
      form === word.form && kana(reading) === kana(word.reading)).map(({ audio }) => audio));
    const audio = recordings.length === 1 ? recordings[0] : undefined;
    const detail = describe(word);
    const expected = wordReadings(word);
    const contextual = expected.length === 1 ? (examplesByWord.get(word.id) ?? []).find(({ text, reading }) =>
      text.slice(0, -1).length > word.form.length && text.split(word.form).length === 2 && kana(reading).includes(expected[0])) : undefined;
    return { ...detail, type: "word", title: word.form, reading: word.reading, meaning: word.sense,
      explanation: detail.explanation || word.sense, ...(audio && { audio }),
      ...(/\p{Script=Katakana}/u.test(word.form) && { requiresKatakana: true }),
      questions: buildWordQuestions(word, position, words, byReading, byForm, bySense,
        source.vocabulary?.get(word.id) ?? [], audio, contextual) };
  });
  const grammarUnits = grammar.map((item): N5StudyUnit => {
    const detail = describe(item);
    return { ...detail, type: "grammar", title: item.pattern, meaning: item.meaning, explanation: detail.explanation || item.meaning,
      questions: buildGrammarQuestions(item, source.grammar?.get(item.id), meanings) };
  });
  const kanjiUnits = kanji.map((item): N5StudyUnit => {
    const detail = describe(item);
    const links = source.kanji?.get(item.id)?.examples ?? [];
    return { ...detail, type: "kanji_reading", title: item.form, reading: item.reading, explanation: detail.explanation || item.reading,
      questions: [buildKanjiQuestion(item, links, hanziReadingsByExample, contextualMaterials)] };
  });
  // Cover all three families alongside one another and bring fixed-listening prerequisites forward.
  const priority = new Map((source.priority ?? []).map((id, index) => [id, index]));
  return [wordUnits, grammarUnits, kanjiUnits].flatMap((group) => group.map((unit, position) => ({ unit, rank: position / group.length })))
    .sort((left, right) => (priority.get(left.unit.id) ?? priority.size) - (priority.get(right.unit.id) ?? priority.size) || left.rank - right.rank)
    .map(({ unit }) => unit);
}

export function buildN5StudySupplement(catalog: ContentCatalog): N5StudyResource[] {
  if (!catalog.n5Reference) return [];
  const points = new Set(catalog.knowledgePoints.map(({ id }) => id));
  const materials = new Map(catalog.materials.filter(({ review }) => review.status === "approved").map((material) => [material.id, material]));
  const pairReferences = new Map(catalog.kanaDiscrimination.map(({ id, options }) => [id, options]));
  const grammar = new Map(catalog.grammarSkeleton.map(({ id, sample_ids }) => [`grammar:${id}`, sample_ids]));
  const words = indexMany(catalog.knowledgePoints.filter((item) => item.type === "word"), (word) =>
    wordReadings(word).map((reading) => `word:${word.form}/${reading}`));
  function resolve(reference: string): string[] {
    if (points.has(reference)) return [reference];
    if (reference.startsWith("grammar:")) return (grammar.get(reference) ?? []).filter((id) => points.has(id));
    if (!reference.startsWith("word:")) return [];
    const marker = reference.lastIndexOf("/") + 1;
    return (words.get(reference.slice(0, marker) + kana(reference.slice(marker))) ?? []).map(({ id }) => id);
  }

  const concepts = catalog.n5Reference.concepts.map(({ id, content, recordings }): N5StudyResource => {
    const prerequisites = unique(content.covers.flatMap(resolve));
    const minimumPrerequisites = content.trigger.type === "after_examples" ? content.trigger.min : 0;
    if (prerequisites.length < minimumPrerequisites) throw new Error("N5 概念缺少可达前置 " + id);
    const examples = content.examples.flatMap((example): N5StudyExample[] => {
      if (!("ref" in example)) {
        const audio = recordings.find(({ asset }) => asset.id === example.id && asset.text === example.text && asset.reading === example.reading)?.audio;
        return [exampleFrom({ ...example, audio })];
      }
      const material = materials.get(example.ref);
      if (material) return [exampleFrom(material)];
      const pair = pairReferences.get(example.ref);
      if (!pair) throw new Error(`N5 概念找不到已审例句 ${id} ${example.ref}`);
      return pair.map(({ text, kana: reading, meaning, audio }) => exampleFrom({ text, reading, zh: meaning ?? "", audio }));
    });
    const checks = content.checks.map(({ prompt, options, accepted }): N5StudyCheck => ({
      kind: options ? "choice" : "input", prompt, ...(options && { options }), accepted,
      answerMode: "exact",
    }));
    return { id, type: "concept", title: content.title, body: content.body, examples, prerequisites,
      minimumPrerequisites, checks };
  });
  const quantities = catalog.n5Reference.quantities.map(({ id }): N5StudyResource => {
    const material = materials.get(id);
    if (!material) throw new Error("N5 数量例句未加入教学目录 " + id);
    return { id, type: "quantity", title: material.zh, body: material.zh, examples: [exampleFrom(material)],
      prerequisites: material.items, minimumPrerequisites: material.items.length, checks: [] };
  });
  return [...concepts, ...quantities];
}

export function loadN5StudyCurriculum(catalog: ContentCatalog, directory?: string) {
  if (!directory) return { units: buildN5StudyCurriculum(catalog), resources: buildN5StudySupplement(catalog) };
  const grammar = new Map(readMountedN5GrammarRecords(directory).map(({ id, content }) => [id, content.item.exercise]));
  const kanji = new Map(readMountedN5KanjiRecords(directory).map(({ id, content }) => [id, content]));
  const vocabulary = new Map([...readMountedN5Text(directory, "vocabulary")].map(([id, { version, payload }]) => {
    const { content } = reviewedWord.parse(payload);
    if (id !== content.id || reviewedContentDigest(payload) !== version) throw new Error("N5 词汇答案的编号或指纹不符 " + id);
    return [id, content.answers];
  }));
  const priority = unique(readMountedFixedListening(directory).flatMap(({ prerequisites }) => prerequisites.map(({ itemId }) => itemId)));
  return { units: buildN5StudyCurriculum(catalog, { grammar, kanji, vocabulary, priority }), resources: buildN5StudySupplement(catalog) };
}
