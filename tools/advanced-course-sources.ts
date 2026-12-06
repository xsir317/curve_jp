import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

export type AdvancedLevel = "N2" | "N1";
type Location = { sourceFile: string; sourceLine: number };
type LessonRow = Location & { id: string; lessonId: string };
type Example = { text: string; reading: string; meaning: string };
type Priority = "优先" | "常规" | "低优先";

export type AdvancedLessonSource = Location & { id: string; title: string };

export type AdvancedGrammarSource = LessonRow & {
  sourceKey: string;
  sourceQualifier: string;
  form: string;
  priority: Priority;
  mode: "识别" | "拟产出";
  explanation: string;
  example: Example;
};

export type AdvancedVocabularySource = LessonRow & {
  form: string;
  reading: string;
  readings: string[];
  pos: string;
  priority: Priority;
  cardType: "语境卡" | "简卡" | "跨级复现";
  meaning: string;
  note: string;
  example?: Example;
  source: string;
  sourceIds: string[];
};

export type AdvancedKanjiSource = LessonRow & {
  glyph: string;
  reading: string;
  readingLabel: string;
  kind: "on" | "kun" | "contextual";
  examples: { form: string; reading: string }[];
  note: string;
  source: string;
};

export type AdvancedMaterialSentence = LessonRow & Example & {
  role?: string;
  heading?: string;
  marker?: string;
};

export type AdvancedMaterialAttachment = {
  title: string;
  introduction: string[];
  columns: string[];
  rows: string[][];
  glosses: Example[];
};

export type AdvancedMaterialSource = LessonRow & {
  title: string;
  titleExamples: Example[];
  attachments: AdvancedMaterialAttachment[];
  sentences: AdvancedMaterialSentence[];
};

export type AdvancedQuestionSource = LessonRow & {
  kind: "choice" | "text" | "reorder";
  sourceType: string;
  sourceTarget: string;
  prompt: string;
  options: { id: string; text: string }[];
  expected: string[];
  feedback: string;
  targetIds: string[];
  materialIds: string[];
  materialSentenceIds: string[];
  receipt?: string;
};

export type AdvancedModuleSource = Location & {
  id: string;
  title: string;
  lessons: AdvancedLessonSource[];
  grammar: AdvancedGrammarSource[];
  vocabulary: AdvancedVocabularySource[];
  kanji: AdvancedKanjiSource[];
  materials: AdvancedMaterialSource[];
  questions: AdvancedQuestionSource[];
  receipt?: string;
};

type Line = Location & { text: string; lessonCode?: string; heading?: string };
type TableRow = Line & { cells: string[] };
type Table = { header: TableRow; rows: TableRow[] };
type Draft = { lines: Line[]; tables: Table[]; lessons: AdvancedLessonSource[] };
type Read = (file: string) => Draft;

const blank = (text: string) => text === "—" ? "" : text;
const reviewPath = /^docs\/reviews\/[a-z0-9-]+\.md$/u;
const exactKana = /^[\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u;
const priorities = new Set<Priority>(["优先", "常规", "低优先"]);

function invalid(at: Location, problem: string): never {
  throw new Error(`${at.sourceFile}:${at.sourceLine} ${problem}`);
}

function here({ sourceFile, sourceLine }: Location): Location {
  return { sourceFile, sourceLine };
}

function readDraft(root: string, sourceFile: string, moduleId: string): Draft {
  const lines: Line[] = [];
  const tables: Table[] = [];
  const lessons: AdvancedLessonSource[] = [];
  let table: Table | undefined;
  let lessonCode: string | undefined;
  let heading: string | undefined;
  readFileSync(resolve(root, sourceFile), "utf8").split(/\r?\n/u).forEach((raw, index) => {
    const text = raw.trim();
    const sourceLine = index + 1;
    const supplementLesson = /-[XK]\d{2}$/u.test(moduleId) && /^### (L\d{2})\s+(.+)$/u.exec(text);
    if (text.startsWith("## ") || supplementLesson) {
      const lesson = supplementLesson || /^## (?:M\d{2}-)?(L\d{2})\s+(.+)$/u.exec(text);
      lessonCode = lesson?.[1];
      heading = undefined;
      if (lesson) lessons.push({ sourceFile, sourceLine, id: `${moduleId}-${lesson[1]}`, title: lesson[2] });
    } else if (text.startsWith("### ")) {
      heading = text.slice(4);
    }
    const line = { text, sourceFile, sourceLine, lessonCode, heading };
    lines.push(line);
    if (!text.startsWith("|") || !text.endsWith("|")) {
      table = undefined;
      return;
    }
    const cells = text.slice(1, -1).split("|").map((cell) => cell.trim());
    const row = { ...line, cells };
    if (!table) {
      table = { header: row, rows: [] };
      tables.push(table);
      return;
    }
    if (cells.every((cell) => /^:?-{3,}:?$/u.test(cell))) return;
    if (cells.length !== table.header.cells.length) invalid(row, "表格列数与表头不符。");
    table.rows.push(row);
  });
  return { lines, tables, lessons };
}

function matchingRows(draft: Draft, header: string, columns: number[]): TableRow[] {
  return draft.tables.filter((table) => table.header.cells[0] === header).flatMap((table) => {
    if (!columns.includes(table.header.cells.length)) invalid(table.header, "教学表头列数不符。");
    return table.rows;
  });
}

function item(row: TableRow, moduleId: string, kind: string, lessonCode = row.lessonCode): LessonRow {
  const [id] = row.cells;
  const prefix = `${moduleId}-${kind}`;
  if (!id.startsWith(prefix) || !/^\d{2}$/u.test(id.slice(prefix.length)) || !/^L0[1-3]$/u.test(lessonCode ?? "")) {
    invalid(row, `${id} 的完整编号或课次不符。`);
  }
  return { ...here(row), id, lessonId: `${moduleId}-${lessonCode}` };
}

function example(row: Location, text: string, reading: string, meaning: string): Example {
  if (![text, reading, meaning].every(blank) || /\p{Script=Han}/u.test(reading)) {
    invalid(row, "日文、假名或中文译文缺失，或假名含汉字。");
  }
  return { text, reading, meaning };
}

function priorityValue(row: Location, value: string): Priority {
  if (!priorities.has(value as Priority)) invalid(row, `未知优先级「${value}」。`);
  return value as Priority;
}

function readGrammar(draft: Draft, moduleId: string): AdvancedGrammarSource[] {
  const explicitLessons = new Map(draft.lines.flatMap(({ text }) => {
    const assignment = /^(G\d{2}) 作为 (L\d{2}) 的复现条目。$/u.exec(text);
    return assignment ? [[assignment[1], assignment[2]] as const] : [];
  }));
  return matchingRows(draft, "编号", [8]).map((row) => {
    const [, pattern, rawPriority, mode, explanation, text, reading, meaning] = row.cells;
    const source = /^([^\x60]*)\x60([^\x60]+)\x60 · (.+)$/u.exec(pattern);
    if (!source || !explanation || (mode !== "识别" && mode !== "拟产出")) invalid(row, "语法来源、说明或方式不符。");
    return {
      ...item(row, moduleId, "G", row.lessonCode ?? explicitLessons.get(row.cells[0].slice(-3))),
      sourceKey: source[2], sourceQualifier: source[1].trim(), form: source[3],
      priority: priorityValue(row, rawPriority), mode, explanation, example: example(row, text, reading, meaning),
    };
  });
}

function vocabularyEntry(row: TableRow, moduleId: string): AdvancedVocabularySource {
  const [, form, rawReadings, pos, rawPriority, cardType, meaning, note, text, exampleReading, zh, source] = row.cells;
  const readings = rawReadings.split("／");
  if (!form || readings.some((reading) => !exactKana.test(reading)) || !pos || !meaning || !source ||
      (cardType !== "语境卡" && cardType !== "简卡" && cardType !== "跨级复现")) {
    invalid(row, "词形、读音、词性、义项或卡型不符。");
  }
  const hasExample = [text, exampleReading, zh].some(blank);
  return {
    ...item(row, moduleId, "V"), form, reading: readings[0], readings, pos, priority: priorityValue(row, rawPriority), cardType,
    meaning, note: blank(note), ...(hasExample ? { example: example(row, text, exampleReading, zh) } : {}),
    source, sourceIds: [...source.matchAll(/\x60([a-f0-9]{10}|V\d+)\x60/gu)].map(([, id]) => id),
  };
}

function readVocabulary(draft: Draft, moduleId: string): AdvancedVocabularySource[] {
  return matchingRows(draft, "编号", [12]).map((row) => vocabularyEntry(row, moduleId));
}

function readKanji(draft: Draft, moduleId: string, allowPending = false): AdvancedKanjiSource[] {
  const kinds = { 音读: "on", 训读: "kun", 词中读音: "contextual" } as const;
  return matchingRows(draft, "复核号", [8, 9]).map((row) => {
    const [, lesson, glyph, rawReading, words, note, source, initial, revision] = row.cells;
    const reading = /^(音读|训读|词中读音)\s+([^・（\s]+)(?:・[^（\s]+)?(?:（[^）]+）)?$/u.exec(rawReading);
    const review = blank(revision ?? "") || initial;
    if (!/^\p{Script=Han}$/u.test(glyph) || !reading || !exactKana.test(reading[2]) ||
        !note || !source || (!allowPending && review !== "正确")) {
      invalid(row, "汉字读音、说明、来源或复核结论不符。");
    }
    if (row.lessonCode && row.lessonCode !== lesson) invalid(row, "汉字表内课次与课次标题不符。");
    const examples = words.split("、").map((word) => {
      const parsed = /^(.+)（([^）]+)）$/u.exec(word);
      if (!parsed || !exactKana.test(parsed[2])) invalid(row, `例词「${word}」缺有效整词读音。`);
      return { form: parsed[1], reading: parsed[2] };
    });
    return {
      ...item(row, moduleId, "K", lesson), glyph, reading: reading[2], readingLabel: rawReading,
      kind: kinds[reading[1] as keyof typeof kinds],
      examples, note, source,
    };
  });
}

function materialAttachments(draft: Draft, lessonCode: string): AdvancedMaterialAttachment[] {
  const tables = draft.tables.filter(({ header }) => header.lessonCode === lessonCode && header.heading?.startsWith("別表"));
  return tables.filter(({ header }) => header.cells[0] === "部屋").map(({ header, rows }) => {
    const intro = draft.lines.slice(0, header.sourceLine - 1).filter((line) =>
      line.lessonCode === lessonCode && line.heading === header.heading && line.text && !line.text.startsWith("### ")
    );
    const glosses = tables.find((table) => table.header.heading === header.heading && table.header.cells[0] === "日文");
    return {
      title: header.heading!, introduction: intro.map(({ text }) => text), columns: header.cells,
      rows: rows.map(({ cells }) => cells), glosses: (glosses?.rows ?? []).map((row) =>
        example(row, row.cells[0], row.cells[1], row.cells[2])),
    };
  });
}

function readMaterials(draft: Draft, moduleId: string): AdvancedMaterialSource[] {
  const rows = [...matchingRows(draft, "分句", [4, 5]), ...matchingRows(draft, "注记", [4])].sort((a, b) =>
    a.sourceLine - b.sourceLine);
  const unplaced = rows.find((row) => !row.lessonCode);
  if (unplaced) invalid(unplaced, "材料分句缺课次。");
  return draft.lessons.map((lesson) => {
    const lessonCode = lesson.id.slice(-3);
    const code = `R${lessonCode.slice(1)}`;
    const id = `${moduleId}-${code}`;
    const sentences = rows.filter((row) => row.lessonCode === lessonCode).map((row) => {
      const [rawId] = row.cells;
      const reference = /^(R\d{2}-\d+)(?:（(※)）)?$/u.exec(rawId);
      if (!reference || !reference[1].startsWith(`${code}-`)) invalid(row, `材料分句「${rawId}」与课次不符。`);
      const role = row.cells.length === 5 ? row.cells[1] : undefined;
      const [text, reading, meaning] = row.cells.slice(-3);
      return {
        ...here(row), id: `${moduleId}-${reference[1]}`, lessonId: lesson.id, ...example(row, text, reading, meaning),
        ...(role ? { role } : {}), ...(row.heading ? { heading: row.heading } : {}),
        ...(reference[2] ? { marker: reference[2] } : {}),
      };
    });
    if (sentences.length === 0) invalid(lesson, `材料 ${id} 没有审定分句。`);
    const titleExamples = draft.lines.filter((line) => line.lessonCode === lessonCode).flatMap((line) => {
      const title = /^\*\*(.+?)\*\*（([^／]+)／(.+)）$/u.exec(line.text);
      return title ? [example(line, title[1], title[2], title[3])] : [];
    });
    return {
      ...here(lesson), id, lessonId: lesson.id, title: lesson.title, sentences, titleExamples,
      attachments: materialAttachments(draft, lessonCode),
    };
  });
}

function readOptions(row: TableRow, value: string): { prompt: string; options: AdvancedQuestionSource["options"] } {
  const laterOptions = [...value.matchAll(/\u3000([B-E])\s+/gu)];
  const second = laterOptions[0]?.index;
  // The prose may itself mention 資料 A. The full-width option separators identify B onwards.
  const firstOption = second === undefined ? undefined :
    [...value.slice(0, second).matchAll(/[ \u3000。？！；）】」](A)\s+/gu)].at(-1);
  if (!firstOption || laterOptions.some((marker, index) => marker[1] !== "BCDE"[index])) {
    invalid(row, `${row.cells[0]} 的选项标号不连续。`);
  }
  const markers = [firstOption, ...laterOptions];
  const first = firstOption.index;
  const options = markers.map((marker, index) => ({
    id: marker[1], text: value.slice(marker.index + marker[0].length, markers[index + 1]?.index).trim(),
  }));
  const boundary = value[first];
  const prompt = value.slice(0, /\s/u.test(boundary) ? first : first + 1).trim();
  if (!prompt || options.some(({ text }) => !text) || new Set(options.map(({ text }) => text)).size !== options.length) {
    invalid(row, `${row.cells[0]} 的题面或选项为空或重复。`);
  }
  return { prompt, options };
}

function readAnswers(
  row: TableRow, sourceType: string, value: string, answer: string,
): Pick<AdvancedQuestionSource, "kind" | "prompt" | "options" | "expected"> {
  const keyedReadingChoice = sourceType === "读音" && /^[A-E]$/u.test(answer);
  if (sourceType === "接续" || (sourceType === "读音" && !keyedReadingChoice)) {
    const expected = answer.split(/\s*／\s*/u);
    if (expected.some((part) => !part) || !value) invalid(row, `${row.cells[0]} 缺题面或可接受写法。`);
    return { kind: "text", prompt: value, options: [], expected };
  }
  const { prompt, options } = readOptions(row, value);
  const choices = options.map(({ id }) => id);
  if (sourceType === "重组" && answer.includes("→")) {
    const sequence = answer.split("→");
    if (sequence.length !== choices.length || new Set(sequence).size !== choices.length ||
        sequence.some((part) => !choices.includes(part))) invalid(row, `${row.cells[0]} 的重组答案未逐项使用片段。`);
    return { kind: "reorder", prompt, options, expected: [answer] };
  }
  const expected = answer.split(/\s*[、／＋]\s*/u);
  if (expected.some((part) => !choices.includes(part)) || new Set(expected).size !== expected.length) {
    invalid(row, `${row.cells[0]} 的正答「${answer}」与选项不符。`);
  }
  return { kind: "choice", prompt, options, expected };
}

function targetReferences(row: TableRow, sourceTarget: string): string[] {
  const targets = sourceTarget.split(/[、／]/u).map((item) => item.trim());
  const references = targets.flatMap((part) => {
    if (/^附表 [A-D](?:–[A-D])?$/u.test(part)) return [];
    if (/^(?:[GVK]\d{2}|R\d{2}-\d+)$/u.test(part)) return [part];
    const range = /^(R\d{2})-(\d+)–\1-(\d+)$/u.exec(part);
    if (!range || +range[2] > +range[3]) invalid(row, `未知题目目标「${part}」。`);
    return Array.from({ length: +range[3] - +range[2] + 1 }, (_, index) => `${range[1]}-${+range[2] + index}`);
  });
  return [...new Set(references)];
}

function readQuestions(draft: Draft, module: Omit<AdvancedModuleSource, "questions">): AdvancedQuestionSource[] {
  const moduleId = module.id;
  const cards = new Map([...module.grammar, ...module.vocabulary, ...module.kanji].map((card) => [card.id, card]));
  const sentences = new Map(module.materials.flatMap((material) =>
    material.sentences.map((sentence) => [sentence.id, { sentence, material }] as const)));
  const types = new Set(["理解", "词义", "阅读", "接续", "读音", "统合理解", "信息检索", "选义", "读音选择", "接续选择", "重组"]);
  return matchingRows(draft, "题号", [6, 7]).map((row) => {
    const [id, sourceTarget, sourceType, value, answer, feedback, receipt] = row.cells;
    if (!types.has(sourceType) || !feedback) invalid(row, `题型「${sourceType}」未知或缺作答反馈。`);
    if (receipt !== undefined && !reviewPath.test(receipt)) invalid(row, `${id} 的外审回执须指向仓库 docs/reviews 下的 Markdown 文件。`);
    const localTarget = sourceTarget.startsWith(`${moduleId}-`) ? sourceTarget.slice(moduleId.length + 1) : sourceTarget;
    const references = targetReferences(row, localTarget).map((reference) => `${moduleId}-${reference}`);
    const targetIds: string[] = [];
    const materialIds = new Set<string>();
    const materialSentenceIds: string[] = [];
    const lessonIds = references.map((id) => {
      const card = cards.get(id);
      if (card) {
        targetIds.push(id);
        return card.lessonId;
      }
      const reference = sentences.get(id);
      if (!reference) invalid(row, `${row.cells[0]} 引用未知教学目标 ${id}。`);
      materialIds.add(reference.material.id);
      materialSentenceIds.push(id);
      return reference.sentence.lessonId;
    });
    // A reading question appears once all of its input has been introduced.
    const latest = lessonIds.sort().at(-1);
    if (!latest) invalid(row, `${row.cells[0]} 缺课内目标。`);
    return {
      ...item(row, moduleId, "Q", latest.slice(-3)), ...readAnswers(row, sourceType, value, answer), feedback,
      sourceType, sourceTarget, targetIds, materialIds: [...materialIds], materialSentenceIds, ...(receipt && { receipt }),
    };
  });
}

function readModule(read: Read, moduleId: string): AdvancedModuleSource {
  const index = read("README.md");
  const first = index.lines[0];
  const title = first.text.match(/^# N[12]-M\d{2} (.+?) ·/u)?.[1];
  if (!title || !first.text.startsWith(`# ${moduleId} `)) invalid(first, `模块 ${moduleId} 缺标题。`);
  const grammarDraft = read("grammar.md");
  const module = {
    ...here(first), id: moduleId, title, lessons: grammarDraft.lessons,
    grammar: readGrammar(grammarDraft, moduleId),
    vocabulary: readVocabulary(read("vocabulary.md"), moduleId),
    kanji: readKanji(read("kanji.md"), moduleId),
    materials: readMaterials(read("materials.md"), moduleId),
  };
  const questions = readQuestions(read("questions.md"), module);
  if (module.lessons.map(({ id }) => id).join("/") !== ["L01", "L02", "L03"].map((code) => `${moduleId}-${code}`).join("/")) {
    invalid(first, `模块 ${moduleId} 须按顺序含三课。`);
  }
  const sentences = module.materials.flatMap((material) => material.sentences);
  for (const rows of [module.grammar, module.vocabulary, module.kanji, module.materials, sentences, questions]) {
    if (!rows.length || new Set(rows.map(({ id }) => id)).size !== rows.length) {
      invalid(first, `模块 ${moduleId} 缺教学行、材料或题目，或编号重复。`);
    }
  }
  return { ...module, questions };
}

export function readAdvancedCourseSources(level: AdvancedLevel, root = process.cwd()): AdvancedModuleSource[] {
  return Array.from({ length: 8 }, (_, index) => {
    const moduleCode = `m${String(index + 1).padStart(2, "0")}`;
    const moduleId = `${level}-${moduleCode.toUpperCase()}`;
    const moduleDir = `docs/content-staging/${level.toLowerCase()}/draft/${moduleCode}`;
    return readModule((file) => readDraft(root, `${moduleDir}/${file}`, moduleId), moduleId);
  });
}

type SupplementKind = "vocab" | "kanji";

function supplementPaths(level: AdvancedLevel, volume: string, kind: SupplementKind) {
  if (!/^\d{2}$/u.test(volume)) throw new Error(`无效${kind === "kanji" ? "汉字" : "词汇"}册编号：${volume}。`);
  const directory = `docs/content-staging/${level.toLowerCase()}`;
  return { source: `${directory}/supplements/${kind}-${volume}.md`, inventory: `${directory}/${kind}/${volume}.md` };
}

function supplementQuestions(draft: Draft, module: Omit<AdvancedModuleSource, "questions">, cards: LessonRow[], label: string) {
  const questions = readQuestions(draft, module);
  if (!module.lessons.length || new Set(questions.map(({ id }) => id)).size !== questions.length ||
      module.lessons.some(({ id }, index) => {
        const cardCount = cards.filter(({ lessonId }) => lessonId === id).length;
        return id !== `${module.id}-L0${index + 1}` || !cardCount || cardCount > 40 || !questions.some(({ lessonId }) => lessonId === id);
      }) || cards.some(({ lessonId }) => !module.lessons.some(({ id }) => lessonId === id))) {
    invalid(module, `增补课次须按顺序编排，每课有${label}及练习，题号唯一。`);
  }
  return questions;
}

export function readAdvancedVocabularySupplement(level: AdvancedLevel, volume: string, root = process.cwd()): AdvancedModuleSource {
  const moduleId = `${level}-X${volume}`;
  const { source, inventory } = supplementPaths(level, volume, "vocab");
  const draft = readDraft(root, source, moduleId);
  const first = draft.lines[0];
  const title = first?.text.match(new RegExp(`^# ${moduleId} (.+)$`, "u"))?.[1];
  if (!title) invalid({ sourceFile: source, sourceLine: 1 }, `词汇增补模块缺标题 ${moduleId}。`);
  const sourceId = (value: string) => value.replace(/^\x60|\x60$/gu, "");
  const original = readDraft(root, inventory, moduleId).tables.find(({ header }) => header.cells[0] === "来源 ID");
  const candidates = new Map(original?.rows.map(({ cells: [id, form, reading] }) => [sourceId(id), { form, reading }]));
  const selected = new Set<string>();
  const dispositions = matchingRows(draft, "来源 ID", [5]);
  const covered = new Set<string>();
  for (const row of dispositions) {
    const [rawId, form, reading, disposition, reason] = row.cells;
    const id = sourceId(rawId);
    const candidate = candidates.get(id);
    if (!candidate || covered.has(id) || candidate.form !== form || candidate.reading !== reading ||
        !blank(disposition) || !blank(reason)) invalid(row, `来源编号、词形、读音或处置不符：${id}。`);
    covered.add(id);
    if (disposition === "新增送审") selected.add(id);
  }
  if (!candidates.size || covered.size !== candidates.size) invalid(first, "逐条处置未覆盖本册全部来源编号。");
  const vocabulary = matchingRows(draft, "教学号", [12]).map((row) => {
    const [id, rawId, ...fields] = row.cells;
    const entryId = sourceId(rawId);
    const candidate = candidates.get(entryId);
    const entry = vocabularyEntry({ ...row, cells: [id, ...fields, `\x60${entryId}\x60`] }, moduleId);
    if (!selected.delete(entryId) || !candidate || entry.form !== candidate.form || entry.reading !== candidate.reading ||
        (entry.cardType === "语境卡" && !entry.example)) invalid(row, `${id} 未对应新增送审词形或缺语境例句。`);
    return entry;
  });
  if (!vocabulary.length || selected.size || new Set(vocabulary.map(({ id }) => id)).size !== vocabulary.length) {
    invalid(first, "新增送审词与教学卡编号未一一对应。");
  }
  const module = { ...here(first), id: moduleId, title, lessons: draft.lessons, vocabulary, grammar: [], kanji: [], materials: [] };
  return { ...module, questions: supplementQuestions(draft, module, vocabulary, "词卡") };
}

export function readAdvancedKanjiSupplement(level: AdvancedLevel, volume: string, root = process.cwd(),
  { allowPending = false } = {}): AdvancedModuleSource {
  const moduleId = `${level}-K${volume}`;
  const { source, inventory } = supplementPaths(level, volume, "kanji");
  const draft = readDraft(root, source, moduleId);
  const first = draft.lines[0];
  const title = first?.text.match(new RegExp(`^# ${moduleId} (.+)$`, "u"))?.[1];
  if (!title) invalid({ sourceFile: source, sourceLine: 1 }, `汉字增补模块缺标题 ${moduleId}。`);
  const original = matchingRows(readDraft(root, inventory, moduleId), "来源字形", [6]);
  const dispositions = matchingRows(draft, "来源字形", [5]);
  if (!original.length || dispositions.length !== original.length) invalid(first, "逐字处置未覆盖本册全部来源字形。");
  const selected = new Set<string>();
  const covered = new Set<string>();
  for (const [index, row] of dispositions.entries()) {
    const [glyph, on, kun, disposition, reason] = row.cells;
    const [sourceGlyph, sourceOn, sourceKun] = original[index].cells;
    if (!/^\p{Script=Han}$/u.test(glyph) || glyph !== sourceGlyph || on !== sourceOn || kun !== sourceKun ||
        covered.has(glyph) || !blank(disposition) || !blank(reason)) {
      invalid(row, `来源字形、读法、顺序或处置不符：${glyph}。`);
    }
    covered.add(glyph);
    if (disposition === "新增送审") selected.add(glyph);
  }
  const kanji = readKanji(draft, moduleId, allowPending);
  const readingKeys = new Set<string>();
  const teachingGlyphs = new Set<string>();
  for (const entry of kanji) {
    const readingKey = `${entry.glyph}/${entry.reading}`;
    if (!selected.has(entry.glyph) || readingKeys.has(readingKey) ||
        entry.examples.some(({ form }) => !form.includes(entry.glyph))) {
      invalid(entry, `${entry.id} 未对应新增送审字形、拟教读音重复或例词缺该字形。`);
    }
    readingKeys.add(readingKey);
    teachingGlyphs.add(entry.glyph);
  }
  if (!kanji.length || teachingGlyphs.size !== selected.size || new Set(kanji.map(({ id }) => id)).size !== kanji.length) {
    invalid(first, "新增送审字形与教学卡未对应，或教学号重复。");
  }
  const module = { ...here(first), id: moduleId, title, lessons: draft.lessons, kanji, grammar: [], vocabulary: [], materials: [] };
  const questions = supplementQuestions(draft, module, kanji, "汉字目标");
  for (const question of questions) {
    if (question.targetIds.length !== 1 || !question.sourceType.includes("读音") ||
        (question.kind === "choice" ? question.expected.length !== 1 : question.expected.some((answer) => !exactKana.test(answer)))) {
      invalid(question, `${question.id} 须针对一个汉字目标，给出有效的读音答案。`);
    }
  }
  return { ...module, questions };
}

type SupplementApproval = { kind?: SupplementKind; volume: string; receipt: string; sourceSha256: string; receiptSha256: string };

function markdownDigest(root: string, file: string) {
  return createHash("sha256").update(readFileSync(resolve(root, file), "utf8").replace(/\r\n/gu, "\n")).digest("hex");
}

export function readApprovedAdvancedSupplements(level: AdvancedLevel, root = process.cwd()): AdvancedModuleSource[] {
  const registry = `docs/content-staging/${level.toLowerCase()}/supplements/approved.json`;
  if (!existsSync(resolve(root, registry))) return [];
  const approvals: unknown = JSON.parse(readFileSync(resolve(root, registry), "utf8"));
  if (!Array.isArray(approvals)) throw new Error(`${registry} 须为已通过外审的册次清单。`);
  const seen = new Set<string>();
  const modules: Record<SupplementKind, AdvancedModuleSource[]> = { vocab: [], kanji: [] };
  for (const approval of approvals as SupplementApproval[]) {
    const kind = approval?.kind === undefined ? "vocab" : approval.kind;
    if (kind !== "vocab" && kind !== "kanji") throw new Error(`${registry} 有未知的增补类型。`);
    const key = `${kind}/${approval?.volume}`;
    if (!approval || typeof approval.volume !== "string" || seen.has(key) ||
        typeof approval.receipt !== "string" || !reviewPath.test(approval.receipt) ||
        !existsSync(resolve(root, approval.receipt)) || markdownDigest(root, approval.receipt) !== approval.receiptSha256) {
      throw new Error(`${registry} 有重复册次或缺少匹配的外审回执。`);
    }
    const { source } = supplementPaths(level, approval.volume, kind);
    if (markdownDigest(root, source) !== approval.sourceSha256) throw new Error(`${source} 的外审稿本摘要不符。`);
    seen.add(key);
    const read = kind === "kanji" ? readAdvancedKanjiSupplement : readAdvancedVocabularySupplement;
    modules[kind].push({ ...read(level, approval.volume, root), receipt: approval.receipt });
  }
  const byModule = (left: AdvancedModuleSource, right: AdvancedModuleSource) => left.id.localeCompare(right.id);
  return [...modules.vocab.sort(byModule), ...modules.kanji.sort(byModule)];
}
