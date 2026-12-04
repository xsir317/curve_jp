import { existsSync, mkdirSync, realpathSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { N3_CONTENT_BATCH_ID, N3_COURSE_RECORD_ID, n3StudyCourseRecord } from "../src/content/n3-course.ts";
import {
  createReviewedContentBatch, importReviewedContentBatch, reviewedContentDigest,
  type ReviewedContentBatch, type ReviewedRecord,
} from "../src/content/reviewed-content-db.ts";
import { TeachingCardSchema } from "../src/content/teaching-cards.ts";
import { ExplanationSchema, KnowledgePointSchema, MaterialSchema, MasteryDimensionSchema } from "../src/domain/content.ts";
import { N3CourseSchema, type N3Card, type N3Course, type N3Question } from "../src/domain/n4-study.ts";
import { tableRows } from "./build-n4-audio-plan.ts";
import {
  n3SourcePaths, readN3Grammar, readN3Narratives, readN3Sources, readN3Words,
  type N3Sources, type N3Word,
} from "./n3-course-sources.ts";

export { readN3Sources };

type Module = N3Course["modules"][number];
type Lesson = Module["lessons"][number];
type Point = ReturnType<typeof KnowledgePointSchema.parse>;
type Outline = { id: string; title: string; lessons: { id: string; title: string; owners: string[]; line: number }[] };
type Unit = {
  card: N3Card;
  source: { source: string; line: number; firstRound?: string };
  point?: Point;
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

function buildUnits(sources: N3Sources) {
  const units = new Map<string, Unit>();
  const add = (owner: string, unit: Unit) => {
    if (units.has(owner)) throw new Error(`N3 源条目编号重复：${owner}。`);
    units.set(owner, unit);
  };

  const words = readN3Words(sources.vocabulary);
  for (const word of words) {
    const { owner, title, reading, pos, meaning, collocation, importance, examples, zhTrap, zhRelation, source } = word;
    const pointId = sharedWordPoints.get(`${title}:${reading}`) ?? `w.n3.${owner}`;
    const point = KnowledgePointSchema.parse({
      ...pointFields(pointId, owner), type: "word", form: title, reading, sense: meaning, usage: [pos],
      zh_relation: zhRelation, ...(zhTrap ? { zh_trap: zhTrap } : {}),
    });
    const card: N3Card = {
      id: cardId(owner), kind: "vocabulary", title, reading, pointIds: [pointId], importance, examples,
      explanation: [pos, meaning, collocation && `搭配 ${collocation}`].filter(Boolean).join("\n"),
      ...(zhTrap ? { zhTrap } : {}),
    };
    add(owner, { card, word, point, source });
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

function wordQuestions(unit: Unit, words: readonly N3Word[]): N3Question[] {
  const { card, word } = unit;
  if (!word) throw new Error(`${card.id} 缺少词卡来源。`);
  const { owner, title, meaning, reading, pos, importance } = word;
  const seed = Number.parseInt(reviewedContentDigest(owner).slice(0, 8), 16);
  const alternatives = new Set<string>();
  const samePos = words.filter((other) => other.pos === pos);
  for (const pool of [samePos, words]) {
    for (let index = 0; index < pool.length; index += 1) {
      const other = pool[(seed + index) % pool.length];
      if (other.title !== title && !meaning.includes(other.meaning) && !other.meaning.includes(meaning)) {
        alternatives.add(other.meaning);
      }
      if (alternatives.size >= 3) break;
    }
    if (alternatives.size >= 3) break;
  }
  if (alternatives.size !== 3) throw new Error(`N3 词卡「${title}」缺少不同的辨义选项。`);
  const options = [...alternatives];
  options.splice(seed % 4, 0, meaning);
  const common = { cardId: card.id, item: card.pointIds![0] };
  const questions: N3Question[] = [{
    ...common, id: questionId(owner, 1), kind: "choice", dimension: "知义",
    prompt: `「${title}（${reading}）」在本课学的是哪一个意思？`,
    options, accepted: [meaning], feedback: [meaning, word.zhTrap].filter(Boolean).join("\n"),
    ...(importance === "low" ? { evidence: "weak" } : {}),
  }];
  if (importance === "high" && /\p{Script=Han}/u.test(title)) {
    questions.push({
      ...common, id: questionId(owner, 2), kind: "reading", dimension: "读音",
      prompt: `「${title}」在这个义项中的假名读音是什么？\n${meaning}`,
      accepted: [reading], feedback: `读作「${reading}」。`,
    });
  }
  return questions;
}

function unitRecords(owner: string, unit: Unit, questions: N3Question[]) {
  const { card, point, source } = unit;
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
  if (point) {
    const dimensions = [...new Set(questions.map(({ dimension }) => dimension))];
    const teachingCard = TeachingCardSchema.parse({
      id: card.id, level: "N3", pointId: point.id, explanationId: explanation.id, exampleIds,
      mode: point.levels.includes("N4") ? card.kind === "vocabulary" ? "review" : "extend" : "introduce",
      ...(card.reading ? { displayReadings: [card.reading] } : {}),
      practice: dimensions.map((dimension) => ({
        dimension, exerciseIds: questions.filter((question) => question.dimension === dimension).map(({ id }) => id),
      })),
    });
    records.push(draftRecord("point", point.id, point, source));
    records.push(draftRecord("card", teachingCard.id, teachingCard, source));
  } else {
    records.push(draftRecord("reading-card", card.id, { card, explanationId: explanation.id, exampleIds }, source));
  }
  return records;
}

export function buildN3Content(sources: N3Sources): { course: N3Course; batch: ReviewedContentBatch } {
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
  const identities = new Set<string>();
  for (const { kind, id } of records) {
    const key = `${kind}:${id}`;
    if (identities.has(key)) throw new Error(`N3 内容条目编号重复 ${key}。`);
    identities.add(key);
  }
  const course = N3CourseSchema.parse({ version: reviewedContentDigest(modules), modules });
  const batch = createReviewedContentBatch(N3_CONTENT_BATCH_ID, Object.values(n3SourcePaths), [n3StudyCourseRecord(course), ...records]);
  return { course, batch };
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

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const { values } = parseArgs({ options: { database: { type: "string" } } });
    const { course, batch } = buildN3Content(readN3Sources());
    const inserted = values.database === undefined ? null : writeN3CourseDatabase(values.database, batch);
    const lessons = course.modules.flatMap(({ lessons }) => lessons);
    console.log(JSON.stringify({
      level: "N3", status: "draft", version: course.version,
      modules: course.modules.length, lessons: lessons.length, cards: lessons.flatMap(({ cards }) => cards).length,
      questions: lessons.flatMap(({ questions }) => questions).length, records: batch.records.length, inserted,
    }, null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
