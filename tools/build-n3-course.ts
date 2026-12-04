import { createHash } from "node:crypto";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import {
  N3_CONTENT_BATCH_ID, N3_COURSE_MANIFEST, N3_COURSE_NOTICE, N3_COURSE_RECORD_ID, N3_COURSE_SQLITE,
  N3CourseManifestSchema, n3StudyCourseRecord,
} from "../src/content/n3-course.ts";
import {
  createReviewedContentBatch, importReviewedContentBatch, reviewedContentDigest,
  type ReviewedContentBatch, type ReviewedRecord,
} from "../src/content/reviewed-content-db.ts";
import { TeachingCardSchema } from "../src/content/teaching-cards.ts";
import { ExplanationSchema, KnowledgePointSchema, MaterialSchema, MasteryDimensionSchema } from "../src/domain/content.ts";
import { N3CourseSchema, type N3Card, type N3Course, type N3Question } from "../src/domain/n4-study.ts";
import { tableRows } from "./build-n4-audio-plan.ts";
import {
  n3SourcePaths, readFullN3Sources, readN3Grammar, readN3Narratives, readN3Sources, readN3Words,
  type N3FullSources, type N3Kanji, type N3Sources, type N3Word,
} from "./n3-course-sources.ts";

export { readFullN3Sources, readN3Sources };

type Module = N3Course["modules"][number];
type Lesson = Module["lessons"][number];
type Point = ReturnType<typeof KnowledgePointSchema.parse>;
type Outline = { id: string; title: string; lessons: { id: string; title: string; owners: string[]; line: number }[] };
type Unit = {
  card: N3Card;
  source: { source: string; line: number; firstRound?: string; reviewLine?: number; candidateReading?: string; exampleSource?: string };
  point?: Point;
  reviewPointId?: string;
  word?: N3Word;
};

const lessonColumns = ["课次", "标题", "词汇", "语法", "辨析", "场景"];
const questionColumns = ["归属", "类型", "题干", "选项", "答案", "反馈", "维度"];
const outlineKinds = ["vocabulary", "grammar", "contrast", "scene"] as const;

// Existing N4 point IDs, as built from the matching sense/use in its tracked word/grammar source.
const sharedWordPoints = new Map([["行う:おこなう", "w.n4.v082"], ["承知:しょうち", "w.n4.v295"]]);
const sharedGrammarPoints = new Map([
  "ta-bakari", "you-ni-naru", "you-ni", "tame-ni", "hazu-da", "rashii",
  "ka-embedded-question", "te-kuremasen-ka-te-itadakemasen-ka", "reru-rareru-passive",
  "uchi-ni", "zu-ni", "ni-tsuite",
].map((key) => [key, `g.n4.${key}`]));
sharedGrammarPoints.set("kenjougo-tokushu-mousu", "g.n4.kenjougo");
sharedGrammarPoints.set("ni-yoru-to-ni-yoreba", "g.n4.ni-yoru-to");

const supplementalReviewPoints = new Map([
  ["9d47958486", "w.何.1"],
  ["0f54df5fc1", "w.言う.1"],
  ["140d8ab306", "g.n5.te-wa-ikenai"],
  ["a3e1ac6ec4", "g.n4.ni-yoru-to"],
]);
const oralIuOwner = "0f54df5fc1";
const vocabularyThemes = [
  "经验、变化与时间", "条件与让步", "原因、结果与目的", "判断、推测与传闻",
  "范围、程度与数量", "对比、关联与话题", "授受、请求与语体", "复合表达与篇章",
  "日程与学习习惯", "出行路线与临时安排", "授受与请求用语", "阅读中的指代和说明",
];
const kanjiKinds = { on: "音读", kun: "训读", contextual: "词中读音" } as const;
const kanjiSlots = ["N3-V04", "N3-V10", "N3-V16", "N3-V22", "N3-V28"];
const kanjiPrompts = new Map([
  ["居", "这里用「おります」的辞书形，表示自己或己方的人在某处。"],
  ["怒", "按日常说法「先生に怒られた」里用的读法来填。"],
  ["抱", "这里表示心里产生疑问，如「疑問を抱く」。"],
  ["降", "这里说的是下雨或下雪。"],
  ["流", "本题用音读，整词读作「＿こう」。"],
  ["商", "本题用音读，整词读作「＿にん」。"],
  ["他", "本题用音读，整词读作「＿にん」。"],
  ["昨", "这里「一昨年」的读法是「いっ＿ねん」。"],
  ["米", "这里的「米」指大米。"],
  ["石", "这里的「石」指石头。"],
  ["君", "这里的「君」表示「你」。"],
]);

const commaList = (cell: string) => cell === "—" || cell === "" ? [] : cell.split(",").map((entry) => entry.trim());
const answerList = (cell: string) => cell === "—" || cell === "" ? [] : cell.split("／").map((entry) => entry.trim());

function draftRecord(kind: string, id: string, content: unknown, source: Unit["source"]): ReviewedRecord {
  const payload = { review: { status: "draft", ...source }, content };
  return { kind, id, payload, version: reviewedContentDigest(payload) };
}

function cardId(owner: string) {
  return `card.n3.${owner.toLowerCase()}`;
}

function explanationId(owner: string) {
  return `exp.n3.${owner.toLowerCase()}`;
}

function pointFields(id: string, owner: string) {
  return {
    id, levels: id.startsWith("w.n4.") || id.startsWith("g.n4.") ? ["N4", "N3"] : ["N3"],
    corpus_freq: {}, relations: { prereq: [], confusable: [] }, explanation_id: explanationId(owner),
  };
}

function wordUnit(word: N3Word, pointId: string, reviewPointId?: string): Unit {
  const { owner, title, reading, pos, meaning, collocation, importance, examples, zhTrap, zhRelation, source } = word;
  const oralIu = reviewPointId !== undefined && owner === oralIuOwner;
  const card: N3Card = {
    id: cardId(owner), kind: "vocabulary", title, reading: oralIu ? "いう" : reading,
    pointIds: [pointId], importance, examples,
    explanation: [pos, meaning, collocation && `搭配 ${collocation}`].filter(Boolean).join("\n"),
    ...(zhTrap ? { zhTrap } : {}),
  };
  if (reviewPointId) return { card, word, reviewPointId, source: oralIu ? { ...source, candidateReading: reading } : source };
  const point = KnowledgePointSchema.parse({
    ...pointFields(pointId, owner), type: "word", form: title, reading, sense: meaning, usage: [pos],
    zh_relation: zhRelation, ...(zhTrap ? { zh_trap: zhTrap } : {}),
  });
  return { card, word, point, source };
}

function kanjiUnit(item: N3Kanji, wordMeanings: ReadonlyMap<string, string>): Unit {
  const { glyph, reading, kind, example, n5PointId, source } = item;
  const owner = `kanji-${glyph}-${reading}`;
  const pointId = n5PointId ?? `kr.${glyph}.${reading}`;
  const gloss = wordMeanings.get(`${example.form}:${example.reading}`) ?? `「${glyph}」在这个词中读「${reading}」。`;
  const card: N3Card = {
    id: cardId(owner), kind: "kanji", title: glyph, reading, pointIds: [pointId],
    examples: [{ text: example.form, reading: example.reading, meaning: gloss }],
    explanation: `${kanjiKinds[kind]}「${reading}」。`,
  };
  const provenance = { ...source, exampleSource: example.source };
  if (n5PointId) return { card, source: provenance, reviewPointId: n5PointId };
  const point = KnowledgePointSchema.parse({
    ...pointFields(pointId, owner), type: "kanji_reading", form: glyph, reading, usage: [kanjiKinds[kind]],
  });
  return { card, source: provenance, point };
}

function buildUnits(sources: N3Sources) {
  const units = new Map<string, Unit>();
  const add = (owner: string, unit: Unit) => {
    if (units.has(owner)) throw new Error(`N3 源条目编号重复：${owner}。`);
    units.set(owner, unit);
  };

  const words = readN3Words(sources.vocabulary);
  for (const word of words) {
    const { owner, title, reading } = word;
    const pointId = sharedWordPoints.get(`${title}:${reading}`) ?? `w.n3.${owner}`;
    add(owner, wordUnit(word, pointId));
  }

  for (const { owner, title, explanation, importance, examples, source } of readN3Grammar(sources.grammar)) {
    const pointId = sharedGrammarPoints.get(owner) ?? `g.n3.${owner}`;
    const point = KnowledgePointSchema.parse({
      ...pointFields(pointId, owner), type: "grammar", pattern: title, meaning: explanation, usage: [],
    });
    add(owner, { source, point, card: {
      id: cardId(owner), kind: "grammar", title, explanation, importance, examples, pointIds: [pointId],
    } });
  }

  const wordOwners = new Map<string, string[]>();
  for (const { owner, title, reading } of words) {
    const wordKey = `${title}:${reading}`;
    wordOwners.set(wordKey, [...(wordOwners.get(wordKey) ?? []), owner]);
  }
  for (const kind of ["contrast", "scene"] as const) {
    for (const { owner, title, explanation, examples, source, grammarOwners, targetWords } of
      readN3Narratives(kind === "contrast" ? sources.contrasts : sources.scenes, kind)) {
      const related = owner === "N3-GC05" ? ["tame-ni", "you-ni"] : grammarOwners;
      const focused = targetWords.map(({ form, reading }) => {
        const matches = wordOwners.get(`${form}:${reading}`);
        if (matches?.length !== 1) throw new Error(`${owner} 的焦点词「${form}（${reading}）」无法唯一匹配。`);
        return matches[0];
      });
      const pointIds = [...new Set([...related, ...focused].map((target) => {
        const point = units.get(target)?.point;
        if (!point) throw new Error(`${owner} 引用不存在的词汇或语法 ${target}。`);
        return point.id;
      }))];
      if (!pointIds.length) throw new Error(`${owner} 缺少教学知识点引用。`);
      add(owner, { source, card: { id: cardId(owner), kind, title, explanation, examples, pointIds } });
    }
  }
  return { units, words };
}

function readOutline(markdown: string, units: ReadonlyMap<string, Unit>) {
  const modules: Outline[] = [];
  for (const { cells: [id, title, ...columns], heading, line } of tableRows(markdown, lessonColumns)) {
    const module = /^(N3-M\d{2})\s+(\S.*)$/u.exec(heading);
    if (!module) throw new Error(`N3 第 ${line} 行缺少模块标题。`);
    const [, moduleId, moduleTitle] = module;
    let current = modules.at(-1);
    if (current?.id !== moduleId) {
      if (moduleId !== `N3-M${String(modules.length + 1).padStart(2, "0")}`) {
        throw new Error(`N3 模块编号或顺序不符 ${moduleId}。`);
      }
      modules.push(current = { id: moduleId, title: moduleTitle, lessons: [] });
    }
    const expected = `${moduleId.toLowerCase()}-l${String(current.lessons.length + 1).padStart(2, "0")}`;
    if (id !== expected || !title) throw new Error(`N3 课次须为 ${expected} 且有标题。`);
    const owners = columns.flatMap((column, index) => commaList(column).map((owner) => {
      if (units.get(owner)?.card.kind !== outlineKinds[index] || (index === 3 && owner !== moduleId)) {
        throw new Error(`${id} 的教学归属不符：${owner}。`);
      }
      return owner;
    }));
    if (!owners.length) throw new Error(`${id} 缺少教学内容。`);
    current.lessons.push({ id, title, owners, line });
  }
  if (!modules.length) throw new Error("未读到 N3 编课表。");
  return modules;
}

function questionId(owner: string, order: number) {
  return `n3-${owner.toLowerCase()}-${String(order).padStart(2, "0")}`;
}

function readN3Questions(markdown: string, units: ReadonlyMap<string, Unit>) {
  const questions = new Map<string, { question: N3Question; line: number }[]>();
  for (const { cells: [owner, kind, prompt, optionCell, answerCell, feedback, dimensionCell], line } of tableRows(markdown, questionColumns)) {
    const card = units.get(owner)?.card;
    if (!card || card.kind === "vocabulary") throw new Error(`N3 题目第 ${line} 行的归属不符 ${owner}。`);
    const options = answerList(optionCell);
    const accepted = answerList(answerCell);
    if (!prompt || !feedback || !accepted.length || !accepted.every(Boolean) || new Set(accepted).size !== accepted.length ||
      (kind !== "choice" && kind !== "text" && kind !== "reading") ||
      (kind === "choice" && (options.length < 2 || !options.every(Boolean) || new Set(options).size !== options.length ||
        accepted.length !== 1 || !options.includes(accepted[0]))) || (kind !== "choice" && options.length)) {
      throw new Error(`N3 ${owner} 第 ${line} 行的题面、选项或答案不符。`);
    }
    const dimension = MasteryDimensionSchema.parse(dimensionCell);
    const weak = card.kind !== "grammar" || card.importance === "low";
    if ((dimension !== "理解" && dimension !== "接续" && dimension !== "产出") ||
      (card.importance === "low" && dimension !== "理解")) {
      throw new Error(`N3 ${owner} 的练习维度和教学要求不符。`);
    }
    const previous = questions.get(owner) ?? [];
    const question: N3Question = {
      id: questionId(owner, previous.length + 1), cardId: card.id, kind, accepted, feedback,
      prompt: prompt.replaceAll("<br>", "\n"), item: card.pointIds![0], dimension,
      ...(kind === "choice" ? { options } : {}), ...(weak ? { evidence: "weak" } : {}),
    };
    previous.push({ line, question });
    questions.set(owner, previous);
  }
  return questions;
}

function meaningFragments(meaning: string) {
  return new Set(meaning.replace(/（[^）]*）|\([^)]*\)/gu, "").split(/[、，,；;。／/]/u)
    .map((part) => part.trim()).filter(Boolean));
}

function wordQuestions(unit: Unit, words: readonly N3Word[], supplemental = false): N3Question[] {
  const { card, word } = unit;
  if (!word) throw new Error(`${card.id} 缺少词卡来源。`);
  const { owner, title, meaning, reading, pos, importance } = word;
  const common = { cardId: card.id, item: card.pointIds![0] };
  if (supplemental && owner === oralIuOwner) {
    return [{
      ...common, id: questionId(owner, 1), kind: "choice", dimension: "读音", evidence: "weak",
      prompt: "口语里「と言う」的「言う」可发成「ゆう」。标准假名怎么写？",
      options: ["いう", "ゆう"], accepted: ["いう"],
      feedback: "标准假名写「いう」。「ゆう」是这里可能出现的口语发音。",
    }];
  }
  const grammarReview = supplemental && unit.reviewPointId?.startsWith("g.");
  const seed = Number.parseInt(reviewedContentDigest(owner).slice(0, 8), 16);
  const alternatives = new Set<string>();
  const usedFragments = supplemental ? meaningFragments(meaning) : undefined;
  const samePos = words.filter((other) => other.pos === pos);
  for (const pool of [samePos, words]) {
    for (let index = 0; index < pool.length; index += 1) {
      const other = pool[(seed + index) % pool.length];
      if (other.title === title || meaning.includes(other.meaning) || other.meaning.includes(meaning)) continue;
      if (usedFragments) {
        const fragments = meaningFragments(other.meaning);
        if ([...fragments].some((fragment) => usedFragments.has(fragment))) continue;
        for (const fragment of fragments) usedFragments.add(fragment);
      }
      alternatives.add(other.meaning);
      if (alternatives.size >= 3) break;
    }
    if (alternatives.size >= 3) break;
  }
  if (alternatives.size !== 3) throw new Error(`N3 词卡「${title}」缺少不同的辨义选项。`);
  const options = [...alternatives];
  options.splice(seed % 4, 0, meaning);
  const questions: N3Question[] = [{
    ...common, id: questionId(owner, 1), kind: "choice", dimension: grammarReview ? "理解" : "知义",
    prompt: grammarReview ? `这里的「${word.collocation}」用到了哪个意思？` : `「${title}（${reading}）」在本课学的是哪一个意思？`,
    options, accepted: [meaning], feedback: [meaning, word.zhTrap].filter(Boolean).join("\n"),
    ...(importance === "low" || grammarReview ? { evidence: "weak" } : {}),
  }];
  if (!grammarReview && importance === "high" && /\p{Script=Han}/u.test(title)) {
    questions.push({
      ...common, id: questionId(owner, 2), kind: "reading", dimension: "读音",
      prompt: `「${title}」在这个义项中的假名读音是什么？\n${meaning}`,
      accepted: [reading], feedback: `读作「${reading}」。`,
    });
  }
  return questions;
}

function kanjiQuestion(owner: string, item: N3Kanji, unit: Unit): N3Question {
  const { glyph, reading, example } = item;
  return {
    id: questionId(owner, 1), cardId: unit.card.id, item: unit.card.pointIds![0], kind: "reading", dimension: "读音",
    prompt: [`「${example.form}」中的「${glyph}」读什么？只填写这个字在本词中的假名。`, kanjiPrompts.get(glyph)]
      .filter(Boolean).join("\n"),
    accepted: [reading], feedback: `「${example.form}」读作「${example.reading}」，其中「${glyph}」读「${reading}」。`,
  };
}

function unitRecords(owner: string, unit: Unit, questions: N3Question[]) {
  const { card, point, reviewPointId, source } = unit;
  const materials = card.examples.map((example, index) => {
    const id = `s.n3.${owner.toLowerCase()}.${index + 1}`;
    return MaterialSchema.parse({
      id, kind: "sentence", text: example.text, reading: example.reading, zh: example.meaning,
      items: card.pointIds, domain: "日语课程", source: "curated", review: { status: "draft", reviewers: [] },
    });
  });
  const exampleIds = materials.map(({ id }) => id);
  const explanation = ExplanationSchema.parse({
    id: explanationId(owner), body: card.explanation, examples: exampleIds, contrasts: [],
  });
  const records = [
    draftRecord("explanation", explanation.id, explanation, source),
    ...materials.map((material) => draftRecord("material", material.id, material, source)),
  ];
  if (point || reviewPointId) {
    const dimensions = [...new Set(questions.map(({ dimension }) => dimension))];
    const teachingCard = TeachingCardSchema.parse({
      id: card.id, level: "N3", pointId: point?.id ?? reviewPointId, explanationId: explanation.id, exampleIds,
      mode: reviewPointId ? "review" : point?.levels.includes("N4") ? card.kind === "vocabulary" ? "review" : "extend" : "introduce",
      ...(card.reading ? { displayReadings: [card.reading] } : {}),
      practice: dimensions.map((dimension) => ({
        dimension, exerciseIds: questions.filter((question) => question.dimension === dimension).map(({ id }) => id),
      })),
    });
    if (point) records.push(draftRecord("point", point.id, point, source));
    records.push(draftRecord("card", teachingCard.id, teachingCard, source));
  } else {
    records.push(draftRecord("reading-card", card.id, { card, explanationId: explanation.id, exampleIds }, source));
  }
  return records;
}

function buildBaseCourse(sources: N3Sources) {
  const { units, words } = buildUnits(sources);
  const outline = readOutline(sources.lessons, units);
  const authored = readN3Questions(sources.questions, units);
  const used = new Set<string>();
  const records: ReviewedRecord[] = [];
  const modules: Module[] = outline.map(({ id, title, lessons }) => ({
    id, title, lessons: lessons.map(({ id: lessonId, title, owners, line }) => {
      const cards: N3Card[] = [];
      const questions: N3Question[] = [];
      for (const owner of owners) {
        if (used.has(owner)) throw new Error(`N3 教学素材重复编课 ${owner}。`);
        used.add(owner);
        const unit = units.get(owner)!;
        const items = unit.word
          ? wordQuestions(unit, words).map((question) => ({ question, ...unit.source }))
          : authored.get(owner)?.map(({ question, line }) => ({ question, line, source: n3SourcePaths.questions }));
        if (!items?.length) throw new Error(`N3 ${owner} 缺少编课题目或判分答案。`);
        const ownerQuestions = items.map(({ question }) => question);
        cards.push(unit.card);
        questions.push(...ownerQuestions);
        records.push(...unitRecords(owner, unit, ownerQuestions));
        records.push(...items.map(({ question, ...source }) => draftRecord("exercise", question.id, question, source)));
      }
      const lesson: Lesson = { id: lessonId, title, cards, questions };
      records.push(draftRecord("lesson", lesson.id, {
        title, cards: cards.map(({ id }) => id), questions: questions.map(({ id }) => id),
      }, { source: n3SourcePaths.lessons, line }));
      return lesson;
    }),
  }));
  const unused = [...units.keys()].filter((owner) => !used.has(owner));
  if (unused.length) throw new Error(`N3 有未编课的教学素材：${unused.join("、")}。`);
  return { modules, records, words };
}

function finishCourse(modules: Module[], records: ReviewedRecord[], sources: string[]): { course: N3Course; batch: ReviewedContentBatch } {
  const identities = new Set<string>();
  for (const { kind, id } of records) {
    const key = `${kind}:${id}`;
    if (identities.has(key)) throw new Error(`N3 内容条目编号重复 ${key}。`);
    identities.add(key);
  }
  const course = N3CourseSchema.parse({ version: reviewedContentDigest(modules), modules });
  const batch = createReviewedContentBatch(N3_CONTENT_BATCH_ID, sources, [n3StudyCourseRecord(course), ...records]);
  return { course, batch };
}

export function buildN3Content(sources: N3Sources) {
  const { modules, records } = buildBaseCourse(sources);
  return finishCourse(modules, records, Object.values(n3SourcePaths));
}

type SupplementalEntry = { unit: Unit; questions: N3Question[]; owner: string };

function buildSupplementalModules(
  records: ReviewedRecord[], entries: SupplementalEntry[], kind: "vocabulary" | "kanji",
) {
  const volumes = new Map<string, SupplementalEntry[]>();
  const filename = kind === "kanji" ? /^kanji-(\d{2})\.md$/u : /^(\d{2})-(?:m\d{2}|vocabulary)\.md$/u;
  for (const entry of entries) {
    const source = entry.unit.source.source;
    const volume = filename.exec(basename(source))?.[1];
    if (!volume) throw new Error(`N3 增补条目 ${entry.owner} 的来源册编号不符：${source}。`);
    const existing = volumes.get(volume);
    if (existing) existing.push(entry);
    else volumes.set(volume, [entry]);
  }
  return [...volumes].map(([volume, entries]): Module => {
    const id = `N3-${kind === "kanji" ? "K" : "V"}${volume}`;
    const first = entries[0].unit.card;
    const last = entries[entries.length - 1].unit.card;
    const theme = vocabularyThemes[Number(volume) - 1] ?? `${first.reading}～${last.reading}`;
    const title = kind === "kanji" ? `汉字读音 ${volume}` : `词汇扩充 ${volume} · ${theme}`;
    // Balance each volume across lessons so the last lesson does not become a one-card remainder.
    const lessonCount = Math.ceil(entries.length / 12);
    const lessons: Lesson[] = [];
    for (let index = 0; index < lessonCount; index += 1) {
      const chunk = entries.slice(
        Math.floor(index * entries.length / lessonCount), Math.floor((index + 1) * entries.length / lessonCount),
      );
      const lessonId = `${id.toLowerCase()}-l${String(index + 1).padStart(2, "0")}`;
      const title = `${chunk[0].unit.card.title}～${chunk[chunk.length - 1].unit.card.title}`;
      const cards = chunk.map(({ unit }) => unit.card);
      const questions = chunk.flatMap(({ questions }) => questions);
      lessons.push({ id: lessonId, title, cards, questions });
      for (const { owner, unit, questions } of chunk) {
        records.push(...unitRecords(owner, unit, questions));
        records.push(...questions.map((question) => draftRecord("exercise", question.id, question, unit.source)));
      }
      const { source, line } = chunk[0].unit.source;
      records.push(draftRecord("lesson", lessonId, {
        title, cards: cards.map(({ id }) => id), questions: questions.map(({ id }) => id),
      }, { source, line }));
    }
    return { id, title, lessons };
  });
}

export function buildFullN3Content(sources: N3FullSources) {
  const { modules, records, words } = buildBaseCourse(sources);
  const allWords = [...words, ...sources.additionalWords];
  const wordMeanings = new Map<string, string>();
  for (const word of allWords) {
    const key = `${word.title}:${word.reading}`;
    if (!wordMeanings.has(key)) wordMeanings.set(key, word.meaning);
  }
  const vocabularyModules = buildSupplementalModules(records, sources.additionalWords.map((word) => {
    const review = supplementalReviewPoints.get(word.owner);
    const unit = wordUnit(word, review ?? `w.n3.${word.owner}`, review);
    return { owner: word.owner, unit, questions: wordQuestions(unit, allWords, true) };
  }), "vocabulary");
  const kanjiModules = buildSupplementalModules(records, sources.kanji.map((item) => {
    const owner = `kanji-${item.glyph}-${item.reading}`;
    const unit = kanjiUnit(item, wordMeanings);
    return { owner, unit, questions: [kanjiQuestion(owner, item, unit)] };
  }), "kanji");
  const kanjiAfter = new Map(kanjiModules.map((module, index) => [kanjiSlots[index], module]));
  for (const module of vocabularyModules) {
    modules.push(module);
    const kanji = kanjiAfter.get(module.id);
    if (kanji) {
      modules.push(kanji);
      kanjiAfter.delete(module.id);
    }
  }
  if (kanjiAfter.size) throw new Error("部分 N3 汉字读音课程缺少对应的词汇课程，无法编排。");
  return finishCourse(modules, records, [...new Set([...Object.values(n3SourcePaths), ...sources.sourcePaths])]);
}

function comparablePath(path: string) {
  const absolute = resolve(path);
  const resolved = existsSync(absolute) ? realpathSync(absolute) : existsSync(dirname(absolute))
    ? resolve(realpathSync(dirname(absolute)), basename(absolute)) : absolute;
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

export function writeN3CourseDatabase(file: string, batch: ReviewedContentBatch): number {
  if (!file.trim()) throw new Error("N3 内容数据库路径不可为空。");
  if (batch.id !== N3_CONTENT_BATCH_ID || batch.records.filter(({ kind, id }) =>
    kind === "course" && id === N3_COURSE_RECORD_ID).length !== 1) {
    throw new Error("N3 内容批次缺少唯一课程条目。");
  }
  const absolute = resolve(file);
  const forbidden = ["data/curve.sqlite", process.env.CURVE_DB_PATH].filter((value): value is string => Boolean(value));
  if (forbidden.some((path) => comparablePath(path) === comparablePath(absolute))) {
    throw new Error("目标对应学习数据库路径；请选择单独的 N3 内容 SQLite 文件。");
  }
  mkdirSync(dirname(absolute), { recursive: true });
  const database = new DatabaseSync(absolute);
  try {
    const hasBatches = database.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'reviewed_content_batches'").get();
    if (hasBatches && database.prepare("SELECT 1 FROM reviewed_content_batches WHERE id <> ? LIMIT 1").get(N3_CONTENT_BATCH_ID)) {
      throw new Error("目标包含其他分级教学批次；请选择单独的 N3 内容 SQLite 文件。");
    }
    return importReviewedContentBatch(database, batch);
  } finally {
    database.close();
  }
}

const noticeSource = "content-archive/n3/NOTICE.md";

function approvedRecord(record: ReviewedRecord): ReviewedRecord {
  const { review, content } = record.payload as { review: Unit["source"] & { status: "draft" }; content: unknown };
  const payload = { review: { ...review, status: "approved" }, content };
  return { ...record, payload, version: reviewedContentDigest(payload) };
}

export function writeN3CoursePackage(directory: string, root = process.cwd()) {
  if (!directory.trim()) throw new Error("N3 正式包的目标目录不可为空。");
  const output = resolve(directory);
  if (lstatSync(output, { throwIfNoEntry: false })) throw new Error(`N3 正式包目标已存在：${output}。`);

  const { course, batch: draft } = buildFullN3Content(readFullN3Sources(root));
  const records = draft.records.map((record) => record.kind === "course"
    ? n3StudyCourseRecord(course, "approved") : approvedRecord(record));
  const batch = createReviewedContentBatch(draft.id, draft.sources, records);
  const attribution = readFileSync(resolve(root, noticeSource), "utf8").replace(/\r\n/gu, "\n");
  if (!attribution.trim()) throw new Error("N3 正式包缺少来源和许可说明。");
  const sha256 = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");
  mkdirSync(dirname(output), { recursive: true });
  const parent = realpathSync(dirname(output));
  const stage = mkdtempSync(join(parent, ".n3-package-"));
  try {
    const sqlite = join(stage, N3_COURSE_SQLITE);
    if (writeN3CourseDatabase(sqlite, batch) !== batch.records.length) throw new Error("N3 正式包内容入库条数不符。");
    const database = new DatabaseSync(sqlite, { readOnly: true });
    try {
      if (database.prepare("PRAGMA quick_check").get()?.quick_check !== "ok") throw new Error("N3 正式包 SQLite 完整性检查失败。");
    } finally {
      database.close();
    }
    const notice = join(stage, N3_COURSE_NOTICE);
    writeFileSync(notice, attribution, { flag: "wx" });
    const manifest = N3CourseManifestSchema.parse({
      schemaVersion: 1, level: "N3", status: "approved", version: course.version, batchVersion: batch.version,
      sqlite: { path: N3_COURSE_SQLITE, sha256: sha256(sqlite) },
      attribution: { path: N3_COURSE_NOTICE, sha256: sha256(notice) },
    });
    const manifestPath = join(stage, N3_COURSE_MANIFEST);
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", { flag: "wx" });
    for (const file of [sqlite, notice, manifestPath]) chmodSync(file, 0o644);
    chmodSync(stage, 0o755);
    if (realpathSync(dirname(output)) !== parent || lstatSync(output, { throwIfNoEntry: false })) {
      throw new Error(`N3 正式包目标已存在或父目录已变更：${output}。`);
    }
    renameSync(stage, join(parent, basename(output)));
    return manifest;
  } finally {
    if (existsSync(stage) && dirname(realpathSync(stage)) === parent) rmSync(stage, { recursive: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const { values } = parseArgs({ options: { database: { type: "string" }, package: { type: "string" } } });
    if (values.package !== undefined && values.database !== undefined) {
      throw new Error("请选择 --package 或 --database。");
    }
    if (values.package !== undefined) {
      console.log(JSON.stringify(writeN3CoursePackage(values.package), null, 2));
    } else {
      const { course, batch } = buildFullN3Content(readFullN3Sources());
      const inserted = values.database === undefined ? null : writeN3CourseDatabase(values.database, batch);
      const lessons = course.modules.flatMap(({ lessons }) => lessons);
      console.log(JSON.stringify({
        level: "N3", status: "draft", version: course.version,
        modules: course.modules.length, lessons: lessons.length, cards: lessons.flatMap(({ cards }) => cards).length,
        questions: lessons.flatMap(({ questions }) => questions).length, records: batch.records.length, inserted,
      }, null, 2));
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
