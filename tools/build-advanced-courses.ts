import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { ADVANCED_CONTENT_BATCH_ID, advancedStudyLevels, canReplaceChoiceLabels,
  loadAdvancedCourses, readAdvancedCourseContent } from "../src/content/advanced-course.ts";
import { N4CoursePackage } from "../src/content/n4-course.ts";
import { loadN3CoursePackage } from "../src/content/n3-course.ts";
import { createReviewedContentBatch, importReviewedContentBatch, reviewedContentDigest, reviewedTextRecord,
  type ReviewedContentBatch, type ReviewedRecord } from "../src/content/reviewed-content-db.ts";
import { ExplanationSchema, KnowledgePointSchema, MaterialSchema, type KnowledgePoint } from "../src/domain/content.ts";
import { N3CourseSchema, type N3Card, type N3Course, type N3Question } from "../src/domain/n4-study.ts";
import { resolveAdvancedPointIds } from "./advanced-course-identity.ts";
import { readAdvancedCourseSources, readAdvancedKanjiSupplement, readAdvancedVocabularySupplement, readApprovedAdvancedSupplements,
  type AdvancedKanjiSource, type AdvancedLevel, type AdvancedMaterialSource, type AdvancedModuleSource,
  type AdvancedQuestionSource, type AdvancedVocabularySource } from "./advanced-course-sources.ts";
import { learnerVocabularyGloss } from "./n3-vocabulary-gloss.ts";

type Baseline = NonNullable<Parameters<typeof resolveAdvancedPointIds>[1]>;
type CardAndPoint = { card: N3Card; point?: KnowledgePoint };
const importance = { 优先: "high", 常规: "normal", 低优先: "low" } as const;
const kanjiKind = { on: "音读", kun: "训读", contextual: "词中读音" } as const;
const routeVocabularySource = "N1-M08-V03";
const receiptPath = "docs/content-staging/n2-n1-review.md";
const moduleReceipt = (module: AdvancedModuleSource) =>
  module.receipt ?? `docs/reviews/2026-12-05-${module.id.toLowerCase()}-review.md`;

function plainText(value: string) {
  return value.replace(/\[([^\]]+)\]\([^)]*\)/gu, "$1").replace(/[`*]/gu, "");
}

function reviewedRouteMeaning(meaning: string) {
  // The reviewed 延長 card teaches duration first and route extension under the N1 vocabulary point.
  return meaning.split("也可指").at(1);
}

function reviewRecord(kind: string, id: string, source: { sourceFile: string; sourceLine: number },
  receipt: string, content: unknown) {
  return reviewedTextRecord({ kind, id, content, source: `${source.sourceFile}#L${source.sourceLine}`,
    reviewVersion: receipt, note: "采用模块定稿及外审回执" });
}

function materialText(material: AdvancedMaterialSource) {
  const lines = material.sentences.map(({ text, role, heading, marker }, index) => {
    const label = role ? `${role}　` : "";
    const headingLine = heading && heading !== material.sentences[index - 1]?.heading ? `${heading}\n` : "";
    return `${headingLine}${marker ?? ""}${label}${text}`;
  });
  const attachments = material.attachments.map(({ title, introduction, columns, rows }) =>
    [title, ...introduction, columns.join("　／　"), ...rows.map((row) => row.join("　／　"))].join("\n"));
  return [material.title, ...material.titleExamples.map(({ text }) => text), ...lines, ...attachments].join("\n");
}

function lessonQuestion(question: AdvancedQuestionSource, cards: ReadonlyMap<string, CardAndPoint>,
  materials: ReadonlyMap<string, AdvancedMaterialSource>): N3Question {
  const contexts = question.materialIds.map((id) => {
    const material = materials.get(id);
    if (!material) throw new Error(`${question.id} 引用的材料不存在：${id}。`);
    return materialText(material);
  });
  const owner = contexts.length ? question.materialIds.at(-1) : question.targetIds[0];
  const unit = owner && cards.get(owner);
  if (!unit) throw new Error(`${question.id} 无可用教学卡：${owner ?? question.sourceTarget}。`);
  const { card, point } = unit;
  const reading = question.sourceType.includes("读音");
  const reorder = question.kind === "reorder";
  const kind = question.kind === "choice" ? "choice" : reading ? "reading" : "text";
  const options = kind === "choice" ? question.options.map(({ text }) => text) : undefined;
  const accepted = kind === "choice" ? question.expected.map((id) => question.options.find((option) => option.id === id)?.text ?? "")
    : reorder ? [...new Set(question.expected.flatMap((value) => {
      const compact = value.replace(/[^A-Z]/gu, "");
      return [value, compact, compact.toLowerCase()];
    }))] : question.expected;
  if (!accepted.every(Boolean) || !accepted.length || new Set(accepted).size !== accepted.length ||
      options && (options.length < 2 || new Set(options).size !== options.length ||
        accepted.length !== 1 || !accepted.every((answer) => options.includes(answer)))) {
    throw new Error(`${question.id} 的选项或接受写法无效。`);
  }
  const prompt = [contexts.join("\n\n"), question.prompt,
    reorder ? `${question.options.map(({ id, text }) => `${id} ${text}`).join("\n")}\n请按正确顺序键入片段字母，可直接连续输入。` : "",
  ].filter(Boolean).join("\n\n");
  const dimension = reading ? "读音" : point?.type === "word" || card.pointIds?.[0]?.startsWith("w.") ? "知义"
    : question.sourceType.includes("接续") || question.sourceType.includes("重组") ? "接续" : "理解";
  const weak = contexts.length > 0 || question.targetIds.length > 1;
  return { id: question.id, cardId: card.id, kind, prompt, ...(options && { options }), accepted,
    feedback: question.feedback, dimension, item: card.pointIds?.[0] ?? card.id, ...(weak && { evidence: "weak" }) };
}

function buildModule(level: AdvancedLevel, module: AdvancedModuleSource, pointIds: ReadonlyMap<string, string>,
  points: Set<string>, records: ReviewedRecord[]) {
  const receipt = moduleReceipt(module);
  const units = new Map<string, CardAndPoint>();
  const cardsByLesson = new Map<string, N3Card[]>();
  const questionsByLesson = new Map<string, N3Question[]>();
  const materials = new Map(module.materials.map((material) => [material.id, material]));
  const add = (row: { id: string; lessonId: string; sourceFile: string; sourceLine: number },
    details: Omit<N3Card, "id" | "pointIds">, pointDetails?: (id: string) => KnowledgePoint,
    sharedPointId?: string) => {
    const pointId = pointIds.get(row.id);
    const representsVocabulary = pointId?.startsWith("w.");
    const point = pointDetails && pointId && (details.kind === "vocabulary") === Boolean(representsVocabulary)
      ? pointDetails(pointId) : undefined;
    const cardPointIds = pointId && (sharedPointId ? [sharedPointId, pointId] : [pointId]);
    const card = { ...details, id: `card.${row.id.toLowerCase()}`, ...(cardPointIds && { pointIds: cardPointIds }) };
    if (point && !points.has(point.id)) {
      points.add(point.id);
      records.push(reviewRecord("point", point.id, row, receipt, point));
    }
    units.set(row.id, { card, point });
    const lessonCards = cardsByLesson.get(row.lessonId) ?? [];
    lessonCards.push(card);
    cardsByLesson.set(row.lessonId, lessonCards);
    records.push(reviewRecord("card", card.id, row, receipt, card));
    if (pointId) {
      const exampleIds = card.examples.map(({ text, reading, meaning }, index) => {
        const exampleId = `s.${row.id.toLowerCase()}.${index + 1}`;
        const example = MaterialSchema.parse({ id: exampleId, kind: "sentence", text, reading, zh: meaning,
          items: cardPointIds, domain: module.title, source: "curated", review: { status: "approved", reviewers: [receipt] } });
        records.push(reviewRecord("example", exampleId, row, receipt, example));
        return exampleId;
      });
      const explanationId = `exp.${row.id.toLowerCase()}`;
      const explanation = ExplanationSchema.parse({ id: explanationId, body: card.explanation,
        examples: exampleIds, contrasts: [] });
      records.push(reviewRecord("explanation", explanationId, row, receipt, explanation));
    }
  };
  const base = (row: { id: string }, id: string, usage: string[]) => ({
    id, levels: [level], usage, corpus_freq: {}, relations: { prereq: [], confusable: [] },
    explanation_id: `exp.${row.id.toLowerCase()}`,
  });
  for (const row of module.grammar) {
    const explanation = plainText(row.explanation);
    const pattern = plainText(row.form);
    add(row, { kind: "grammar", title: pattern, explanation, examples: [row.example],
      importance: importance[row.priority] }, (id) => KnowledgePointSchema.parse({
      ...base(row, id, []), type: "grammar", pattern, meaning: explanation,
    }));
  }
  for (const row of module.vocabulary) {
    const [note, reminder] = plainText(row.note).split(/\s*母语提醒(?:（[^）]+）)?\s*/u);
    const zhTrap = reminder?.trim() || undefined;
    const timeAndRoute = row.id === routeVocabularySource;
    const timePoint = timeAndRoute ? pointIds.get("N2-M01-V11") : undefined;
    const routeMeaning = timeAndRoute ? reviewedRouteMeaning(row.meaning) : undefined;
    if (timeAndRoute && (!timePoint || !routeMeaning)) throw new Error(`${row.id} 缺少已审的时长义或线路义。`);
    add(row, { kind: "vocabulary", title: row.form, reading: row.readings.join("／"),
      explanation: [row.meaning, note].filter(Boolean).join("\n"), importance: importance[row.priority],
      examples: row.example ? [row.example] : [], ...(zhTrap && { zhTrap }) }, (id) => KnowledgePointSchema.parse({
      ...base(row, id, [row.pos]), type: "word", form: row.form, reading: row.reading, sense: routeMeaning ?? row.meaning,
      ...(row.readings.length > 1 && { alternate_readings: row.readings.slice(1) }),
      zh_relation: "无对应", ...(zhTrap && { zh_trap: zhTrap }),
    }), timePoint);
  }
  for (const row of module.kanji) {
    const note = plainText(row.note);
    const label = row.readingLabel || `${kanjiKind[row.kind]} ${row.reading}`;
    add(row, { kind: "kanji", title: row.glyph, reading: row.reading,
      explanation: [label, note].filter(Boolean).join("\n"),
      examples: row.examples.map(({ form, reading }) => ({ text: form, reading, meaning: label })) },
    (id) => KnowledgePointSchema.parse({ ...base(row, id, [kanjiKind[row.kind]]), type: "kanji_reading",
      form: row.glyph, reading: row.reading }));
  }
  for (const row of module.materials) {
    const explanation = row.attachments.flatMap(({ title, introduction, columns, rows }) =>
      [title, ...introduction, columns.join("　／　"), ...rows.map((items) => items.join("　／　"))]).join("\n");
    const examples = [...row.titleExamples, ...row.sentences.map(({ text, reading, meaning, role, heading, marker }) => ({
      text: `${marker ?? ""}${text}`, reading, meaning, ...((role || heading) && { role: role || heading }),
    })), ...row.attachments.flatMap(({ glosses }) => glosses)];
    add(row, { kind: "scene", title: row.title, explanation: explanation || "阅读原文并完成材料题。", examples });
    records.push(reviewRecord("material", row.id, row, receipt, row));
  }
  for (const row of module.questions) {
    const question = lessonQuestion(row, units, materials);
    const lessonQuestions = questionsByLesson.get(row.lessonId) ?? [];
    lessonQuestions.push(question);
    questionsByLesson.set(row.lessonId, lessonQuestions);
    records.push(reviewRecord("exercise", row.id, row, row.receipt ?? receipt, { ...question, sourceTargets: row.targetIds,
      materials: row.materialIds, materialSentences: row.materialSentenceIds }));
  }
  const lessons = module.lessons.map(({ id, title }) => ({
    id, title, cards: cardsByLesson.get(id) ?? [], questions: questionsByLesson.get(id) ?? [],
  }));
  return { id: module.id, title: module.title, lessons };
}

function readingQuestion(row: AdvancedVocabularySource | AdvancedKanjiSource, item: string): N3Question | undefined {
  const grading = { id: `${row.id}-reading`, cardId: `card.${row.id.toLowerCase()}`, item,
    kind: "reading", dimension: "读音" } as const;
  if ("readings" in row) {
    if (row.priority === "低优先" || !/\p{Script=Han}/u.test(row.form)) return;
    const accepted = [...new Set(row.readings)];
    const hidesAnswer = (text: string) => accepted.every((reading) => !text.includes(reading));
    const meaning = row.id === routeVocabularySource ? reviewedRouteMeaning(row.meaning) : row.meaning;
    if (!meaning) return;
    const clue = learnerVocabularyGloss(meaning.replace(/^本卡教/u, ""), hidesAnswer);
    if (!clue || !hidesAnswer(row.form)) return;
    return { ...grading, prompt: `「${row.form}」的假名读音是什么？\n${clue}`, accepted,
      feedback: `「${row.form}」可读作${accepted.map((reading) => `「${reading}」`).join("或")}。` };
  }
  const example = row.examples.find(({ form, reading }) => form.indexOf(row.glyph) >= 0 &&
    form.indexOf(row.glyph) === form.lastIndexOf(row.glyph) && !form.includes(row.reading) && reading.includes(row.reading));
  if (!example) return;
  return { ...grading, prompt: `「${example.form}」中的「${row.glyph}」读什么？只填写这个字在本词中的假名。`,
    accepted: [row.reading], feedback: `「${example.form}」读作「${example.reading}」，其中「${row.glyph}」读「${row.reading}」。` };
}

function addReadingPractice(course: N3Course, sources: readonly AdvancedModuleSource[],
  pointIds: ReadonlyMap<string, string>, records: ReviewedRecord[]) {
  const lessons = new Map(course.modules.flatMap(({ lessons }) => lessons.map((lesson) => [lesson.id, lesson])));
  const assessed = new Set([...lessons.values()].flatMap(({ questions }) => questions.flatMap(({ dimension, evidence, item }) =>
    dimension === "读音" && evidence !== "weak" ? [item] : [])));
  for (const module of sources) {
    for (const row of [...module.vocabulary, ...module.kanji]) {
      const item = pointIds.get(row.id);
      if (!item || assessed.has(item)) continue;
      const question = readingQuestion(row, item);
      if (!question) continue;
      const lesson = lessons.get(row.lessonId);
      if (!lesson?.cards.some(({ id }) => id === question.cardId)) throw new Error(`${row.id} 缺少读音题对应的教学卡。`);
      lesson.questions.push(question);
      assessed.add(item);
      records.push(reviewedTextRecord({ kind: "exercise", id: question.id,
        source: `${row.sourceFile}#L${row.sourceLine}`, reviewVersion: moduleReceipt(module),
        note: "使用已审卡片的词义、例词和读音按固定模板派生。",
        content: { ...question, sourceTargets: [row.id], materials: [], materialSentences: [] } }));
    }
  }
}

export function displayCopySource(before: N3Course, edited: N3Course) {
  const editedQuestions = new Map(edited.modules.flatMap(({ lessons }) =>
    lessons.flatMap(({ questions }) => questions.map((question) => [question.id, question]))));
  const choiceCopy: Record<string, string[]> = {};
  const teachingStructure = ({ modules }: N3Course, checkRenaming: boolean) => modules.map((module) => ({
    ...module, lessons: module.lessons.map((lesson) => ({ ...lesson,
      cards: lesson.cards.map(({ explanation, zhTrap, ...card }) => card),
      questions: lesson.questions.map(({ prompt, feedback, ...question }) => {
        const updated = editedQuestions.get(question.id);
        const beforeOptions = question.options;
        const editedOptions = updated?.options;
        if (!checkRenaming || question.kind !== "choice" || updated?.kind !== "choice" ||
          question.distractors || updated.distractors || !beforeOptions || !editedOptions ||
          isDeepStrictEqual(beforeOptions, editedOptions)) return question;
        if (!canReplaceChoiceLabels(beforeOptions, editedOptions) ||
          !isDeepStrictEqual(question.accepted.map((label) => editedOptions[beforeOptions.indexOf(label)]), updated.accepted)) {
          return question;
        }
        choiceCopy[question.id] = beforeOptions;
        return { ...question, options: editedOptions, accepted: updated.accepted };
      }),
    })),
  }));
  if (!isDeepStrictEqual(teachingStructure(before, true), teachingStructure(edited, false))) {
    throw new Error("学员文案更新不能改动教学结构或判分。");
  }
  if (before.version === edited.version) return undefined;
  return { copyFrom: before.version, ...(Object.keys(choiceCopy).length > 0 && { choiceCopy }) };
}

export function buildAdvancedContent(root = process.cwd(), baseline?: Baseline,
  previous?: ReturnType<typeof readAdvancedCourseContent>["courses"],
  { readingPractice = false, readingPracticeCopy = false } = {}) {
  if ((readingPractice || readingPracticeCopy) && !previous) throw new Error("构建读音课程前须提供已审课程包。");
  const sources = advancedStudyLevels.map((level) => ({
    level, modules: [...readAdvancedCourseSources(level, root), ...readApprovedAdvancedSupplements(level, root)],
  }));
  const { pointIds, unresolved } = resolveAdvancedPointIds(sources.flatMap(({ modules }) => modules), baseline ?? {});
  const records: ReviewedRecord[] = [];
  const points = new Set<string>();
  const provenance = new Set([receiptPath]);
  const courses = {} as Record<AdvancedLevel, N3Course>;
  for (const { level, modules } of sources) {
    for (const module of modules) {
      const receipt = moduleReceipt(module);
      if (!existsSync(resolve(root, receipt))) throw new Error(`${module.id} 缺少外审回执。`);
      [module, ...module.grammar, ...module.vocabulary, ...module.kanji, ...module.materials, ...module.questions]
        .forEach(({ sourceFile }) => provenance.add(sourceFile));
      provenance.add(receipt);
      for (const question of module.questions) {
        if (!question.receipt) continue;
        if (!existsSync(resolve(root, question.receipt))) {
          throw new Error(`${question.sourceFile}:${question.sourceLine} ${question.id} 缺少外审回执 ${question.receipt}。`);
        }
        provenance.add(question.receipt);
      }
    }
    const built = modules.map((module) => buildModule(level, module, pointIds, points, records));
    let course = N3CourseSchema.parse({ version: reviewedContentDigest([level, built]), modules: built });
    const prior = previous?.[level];
    let copy: Pick<NonNullable<typeof prior>, "copyFrom" | "choiceCopy"> | undefined;
    if (readingPractice || readingPracticeCopy) {
      if (!prior || (readingPractice && !isDeepStrictEqual(prior.content, course))) {
        throw new Error(`${level} 源稿与已审基础课程包不一致。`);
      }
      addReadingPractice(course, modules, pointIds, records);
      course = N3CourseSchema.parse({ version: reviewedContentDigest([level, course.modules]), modules: course.modules });
      const revised = readingPracticeCopy ? displayCopySource(prior.content, course) : undefined;
      if (revised?.choiceCopy) throw new Error(`${level} 读音包文案修订不能改动选项。`);
      const copyFrom = revised?.copyFrom ?? prior.copyFrom;
      copy = { ...(copyFrom && { copyFrom }), ...(prior.choiceCopy && { choiceCopy: prior.choiceCopy }) };
    } else if (prior) {
      copy = displayCopySource(prior.content, course);
    }
    const payload = { review: { status: "approved", ...copy }, content: course };
    records.push({ kind: "course", id: level.toLowerCase(), payload, version: reviewedContentDigest(payload) });
    courses[level] = course;
  }
  return { batch: createReviewedContentBatch(ADVANCED_CONTENT_BATCH_ID, [...provenance], records), courses,
    unresolved: unresolved.filter(({ id }) => id !== "N1-M08-V03") };
}

function canonicalPath(file: string) {
  const absolute = resolve(file);
  const full = existsSync(absolute) ? realpathSync(absolute) : absolute;
  return process.platform === "win32" ? full.toLowerCase() : full;
}

export function writeAdvancedDatabase(file: string, batch: ReviewedContentBatch): number {
  if (!file.trim() || batch.id !== ADVANCED_CONTENT_BATCH_ID ||
      [process.env.CURVE_DB_PATH, "data/curve.sqlite"].some((other) => other && canonicalPath(other) === canonicalPath(file))) {
    throw new Error("请选择独立的 N2／N1 内容库路径。");
  }
  mkdirSync(dirname(resolve(file)), { recursive: true });
  const database = new DatabaseSync(resolve(file));
  try {
    const hasBatches = database.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'reviewed_content_batches'").get();
    if (hasBatches && database.prepare("SELECT 1 FROM reviewed_content_batches WHERE id != ? OR version != ? LIMIT 1")
      .get(batch.id, batch.version)) throw new Error("目标包含其他课程版本，请新建内容库保留回退路径。");
    return importReviewedContentBatch(database, batch);
  } finally {
    database.close();
  }
}

function main() {
  const { values } = parseArgs({ options: { db: { type: "string" }, n3: { type: "string" }, n4: { type: "string" },
    "copy-from": { type: "string" }, "reading-practice-from": { type: "string" }, "reading-practice-copy-from": { type: "string" },
    "check-supplement": { type: "string", multiple: true }, "check-kanji-supplement": { type: "string", multiple: true } } });
  const checks = [
    ...(values["check-supplement"] ?? []).map((volume) => ({ volume, kanji: false })),
    ...(values["check-kanji-supplement"] ?? []).map((volume) => ({ volume, kanji: true })),
  ];
  if (checks.length) {
    for (const { volume, kanji } of checks) {
      const match = /^(N2|N1)\/(\d{2})$/u.exec(volume);
      if (!match) throw new Error(`请使用例如 N2/01 的册次格式：${volume}。`);
      const level = match[1] as AdvancedLevel;
      const module = kanji ? readAdvancedKanjiSupplement(level, match[2], process.cwd(), { allowPending: true })
        : readAdvancedVocabularySupplement(level, match[2]);
      const cards = kanji ? `${module.kanji.length} 个汉字认读目标` : `${module.vocabulary.length} 张词卡`;
      process.stdout.write(`${module.id}：${module.lessons.length} 课、${cards}、${module.questions.length} 道题。\n`);
    }
    return;
  }
  if (!values.db || !values.n3 || !values.n4) throw new Error("需指定 --db、--n3（内容包目录）和 --n4（course.json）。");
  const n3 = loadN3CoursePackage(values.n3).formalCourse;
  const n4 = N4CoursePackage.parse(JSON.parse(readFileSync(values.n4, "utf8"))).course;
  const n5Words = JSON.parse(readFileSync("docs/content-staging/n5/full/vocabulary.json", "utf8")).items as Baseline["n5Words"];
  const sources = [values["copy-from"], values["reading-practice-from"], values["reading-practice-copy-from"]]
    .filter((file) => file !== undefined);
  if (sources.length > 1 || sources.some((file) => !file.trim())) {
    throw new Error("只可指定一个有效的基线课程包路径。");
  }
  const [baseFile] = sources;
  const previous = baseFile ? readAdvancedCourseContent(baseFile).courses : undefined;
  const { batch, courses, unresolved } = buildAdvancedContent(process.cwd(), { n3, n4, n5Words }, previous, {
    readingPractice: values["reading-practice-from"] !== undefined,
    readingPracticeCopy: values["reading-practice-copy-from"] !== undefined,
  });
  const inserted = writeAdvancedDatabase(values.db, batch);
  loadAdvancedCourses(values.db);
  const report = { batch: batch.version, sha256: createHash("sha256").update(readFileSync(values.db)).digest("hex"),
    records: batch.records.length,
    courses: Object.fromEntries(Object.entries(courses).map(([level, course]) => [level, {
      version: course.version, modules: course.modules.length, lessons: course.modules.flatMap(({ lessons }) => lessons).length,
    }])), unresolved };
  writeFileSync(`${values.db}.manifest.json`, `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify({ ...report, inserted })}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
