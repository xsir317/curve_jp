import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { ADVANCED_CONTENT_BATCH_ID, advancedStudyLevels, loadAdvancedCourses,
  type AdvancedStudyLevel } from "../src/content/advanced-course.ts";
import { createReviewedContentBatch, reviewedContentDigest } from "../src/content/reviewed-content-db.ts";
import { N3CourseSchema, type N3Course } from "../src/domain/n4-study.ts";
import { writeAdvancedDatabase } from "./build-advanced-courses.ts";
import { addElective, loadElectiveBaseline, type ElectiveRow } from "./build-advanced-electives.ts";

const volumeCounts = { N2: 9, N1: 16 } as const;
const lowGroups = { N2: ["01-03", "04-06", "07-09"], N1: ["01-04", "05-08", "09-12", "13-16"] };
const preliminaryReceipts = {
  N2: "2026-12-07-n2-electives-04-09-recheck.md",
  N1: "2026-12-07-n1-electives-01-16-recheck.md",
};
const completeReceipt = "2026-12-07-n1-electives-07-16-recheck.md";
const lowReceipt = "2026-12-07-n1-n2-batch2-recheck.md";
const dispositions = new Set(["后续批次", "待核读法词形", "低优先候选"]);

const readingContexts: Record<string, string> = {
  "0221781ce9": "式典で冠をかぶる", c6ff7af051: "雪の上に残った足跡", a2e9a76dd2: "火山の火口",
  "52c776a959": "山の木々が紅葉する", "46dda2ee7f": "国立大学", "0a81eafbf4": "手を擦る",
  a29550babf: "話題が逸れる", "7a4cf36303": "作業台がゆっくり上下する", "56319c8bb4": "長い月日が流れた",
  "7985190c1e": "髪に艶がある", "8058eb2a5b": "天皇が式典に出席した", "04428b9eb4": "目下の人",
  "9aeb7de3a0": "反応が鈍い", "2b64f87c29": "ご飯を茶碗に盛る", d19fa15a3f: "粋な計らい",
  "15569a3a2f": "一画目の線", ddb83d9881: "努力の証", "408b1b2559": "靴の踵がすり減った",
  "4523ccb200": "この見本は刷りがきれいだ", b68826cd51: "荷を下ろす", "31ce220a2e": "機を織る",
  "6c1de07dfd": "判を押す", "3951ae3c0c": "福を招く", "0b6b5995e3": "さんずい偏",
  "994b68956c": "股を開く", "12b7d3e1db": "小さな社に参る", "096c8b698e": "未年生まれ",
};

type Decision = "core" | "elective" | "reuse" | "excluded";
type ReviewedWord = ElectiveRow & {
  volume: string; receipt: string; decision: Decision; note: string; contextual: boolean; context?: string;
};
type Count = Record<Decision, number> & { sourceRows: number };

function lines(root: string, path: string) {
  return readFileSync(resolve(root, path), "utf8").split(/\r?\n/u);
}

function cells(line: string) {
  return line.split("|").slice(1, -1).map((field) => field.trim());
}

function sourceId(line: string) {
  return /^\| `?([a-f0-9]{10})`? \|/u.exec(line)?.[1];
}

function receiptFor(level: AdvancedStudyLevel, volume: number, kind: string) {
  if (kind === "low") return lowReceipt;
  if (kind === "b") return preliminaryReceipts[level];
  if (level === "N1") {
    if (volume <= 2) return "2026-12-07-n1-electives-03-04-rest-review.md";
    if (volume <= 4) return "2026-12-07-n1-electives-03-04-recheck.md";
    if (volume <= 6) return "2026-12-07-n1-electives-05-06-recheck.md";
    return completeReceipt;
  }
  if (volume <= 3) return "2026-12-07-n2-electives-04-06-rest-review.md";
  if (volume <= 6) return "2026-12-07-n2-electives-07-09-rest-review.md";
  return "2026-12-07-n1-electives-01-02-rest-review.md";
}

function readReviewedWords(root: string, level: AdvancedStudyLevel, sources: Set<string>) {
  const folder = `docs/content-staging/${level.toLowerCase()}`;
  const volumes = Array.from({ length: volumeCounts[level] }, (_, index) => String(index + 1).padStart(2, "0"));
  const expected = new Map<string, { volume: string; form: string; reading: string; queue: string }>();
  for (const volume of volumes) {
    const table = lines(root, `${folder}/supplements/vocab-${volume}.md`);
    const included = new Set(lines(root, `${folder}/electives/${volume}-a.md`).flatMap((line) => sourceId(line) ?? []));
    for (const line of table.slice(table.indexOf("## 逐条处置") + 1)) {
      const id = sourceId(line);
      if (!id || included.has(id)) continue;
      const [, form, reading, queue] = cells(line);
      if (dispositions.has(queue)) {
        if (expected.has(id)) throw new Error(`来源处置编号重复：${id}`);
        expected.set(id, { volume, form, reading, queue });
      }
    }
  }

  const words: ReviewedWord[] = [];
  const files = [
    ...lowGroups[level].map((group) => ({ name: `${group}-low-follow-up`, kind: "low" })),
    ...volumes.flatMap((volume) => ["b", "c"].map((kind) => ({ name: `${volume}-${kind}`, kind }))),
  ];
  for (const { name, kind } of files) {
    const path = `${folder}/electives/${name}.md`;
    sources.add(path);
    const content = lines(root, path);
    const samples = new Map(content.slice(content.indexOf("## 语境样题") + 1)
      .filter((line) => line.startsWith("| ") && cells(line).length === 4)
      .map((line) => { const [form, sentence] = cells(line); return [form, sentence] as const; }));
    let volume = name.slice(0, 2);
    content.forEach((line, index) => {
      volume = /^## 第 (\d+) 册/u.exec(line)?.[1] ?? volume;
      const id = sourceId(line);
      if (!id) return;
      const source = `${path}#L${index + 1}`;
      const row = cells(line);
      const draft = expected.get(id);
      if (!draft || draft.volume !== volume || row[1] !== draft.form || row[2] !== draft.reading ||
          (kind !== "low" && row[3] !== draft.queue) || (kind === "low" && draft.queue !== "低优先候选")) {
        throw new Error(`来源处置不能对账：${source}`);
      }
      expected.delete(id);
      const [form, reading, label, pos, meaning, mode, note] = kind === "low"
        ? [row[1], row[2], row[5], row[3], row[4], row[6], row[7]] : row.slice(4);
      if (!form || !reading || !label || !pos || !meaning || !mode || !note ||
          row.length !== (kind === "low" ? 8 : 11)) throw new Error(`词条字段错误：${source}`);
      let decision: Decision;
      if (label === "排除") decision = "excluded";
      else if (/复用|合并|并入|沿用/u.test(label)) decision = "reuse";
      else if (label.startsWith("核心")) decision = "core";
      else if (/^(选修|辨析|读法词形核定|字形核定|语体识别|语境识别|语境读音)/u.test(label)) decision = "elective";
      else throw new Error(`未知教学归属「${label}」：${source}`);
      const readingQuestion = mode === "假名读音" || mode === "语境读音";
      if ((decision === "core" || decision === "elective") && !readingQuestion &&
          mode !== "词义识别" && mode !== "语境词义识别") throw new Error(`未知新增题型：${source}`);
      const context = readingContexts[id] ?? samples.get(form);
      if (mode === "语境读音" && !readingContexts[id]) throw new Error(`缺少经审语境读音题：${source}`);
      const receipt = receiptFor(level, Number(volume), kind);
      const receiptPath = `docs/reviews/${receipt}`;
      if (!sources.has(receiptPath)) {
        readFileSync(resolve(root, receiptPath));
        sources.add(receiptPath);
      }
      words.push({ source, sourceId: id, volume, receipt, decision, form, reading, pos, meaning,
        note, reminder: "", practice: readingQuestion ? "读音" : "词义识别",
        contextual: mode.startsWith("语境"), context });
    });
  }
  if (expected.size) throw new Error(`${level} 仍缺 ${expected.size} 条来源处置。`);
  return words;
}

function cleanPos(pos: string) {
  return pos.replace(/^名词・サ变(自他两用|他动词|自动词)$/u, "サ变名词・$1");
}

function kana(reading: string) {
  return reading.normalize("NFC").replace(/[ァ-ヶ]/gu, (letter) => String.fromCharCode(letter.charCodeAt(0) - 96));
}

function displayNote(row: ReviewedWord) {
  const note = row.note.replace(/\[[^\]]+\]\([^)]*\)/gu, "").trim();
  if (note === "—" || /来源|主表记|本条|本行|本册|本批|待核|旧卡|出题|交叉|拟|用例|参照|复用|沿用|独立卡|题面|不另考/u.test(note)) return "";
  return note;
}

function contextFor(row: ReviewedWord) {
  if (row.context) return row.context;
  if (!row.contextual) return undefined;
  // The marked-up notes also contain reviewer references and near-synonyms. Only use a Japanese
  // quotation that contains the exact teaching form, and leave ambiguous inflections to the gloss.
  return [...row.note.matchAll(/「([\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}々ー、。・０-９0-9\s]+)」/gu)]
    .map((match) => match[1]).find((text) => text.includes(row.form) && text.length > row.form.length + 1);
}

function meaningOptions(row: ReviewedWord, pool: string[]) {
  // Source glosses furnish the wrong options. Exclude nearby wordings and shared two-character terms.
  const key = row.meaning.replace(/[^\p{Script=Han}]/gu, "");
  const pairs = new Set(Array.from({ length: Math.max(0, key.length - 1) }, (_, i) => key.slice(i, i + 2)));
  const matches = (value: string) => {
    const other = value.replace(/[^\p{Script=Han}]/gu, "");
    return !other || key.includes(other) || other.includes(key) || [...pairs].some((term) => other.includes(term));
  };
  const offset = Number.parseInt(row.sourceId, 16) % pool.length;
  const wrong: string[] = [];
  for (let i = 0; i < pool.length && wrong.length < 3; i += 1) {
    const candidate = pool[(offset + i) % pool.length];
    if (!matches(candidate) && !wrong.includes(candidate)) wrong.push(candidate);
  }
  if (wrong.length !== 3) throw new Error(`无法为「${row.form}」编排三个独立词义选项。`);
  wrong.splice(offset % 4, 0, row.meaning);
  return wrong;
}

export function buildCompleteAdvancedElectives(baseline: string, root = process.cwd()) {
  const { original, records, sources } = loadElectiveBaseline(baseline);
  const courses = {} as Record<AdvancedStudyLevel, N3Course>;
  const audit = {} as Record<AdvancedStudyLevel, Count>;
  const vocabulary = new Set<string>();
  const identity = (form: string, reading: string) => `${form.normalize("NFC")}\0${kana(reading)}`;
  for (const { content } of Object.values(original.courses)) {
    for (const { lessons } of content.modules) for (const { cards } of lessons) for (const card of cards) {
      if (card.kind === "vocabulary" && card.reading) vocabulary.add(identity(card.title, card.reading));
    }
  }
  for (const level of advancedStudyLevels) {
    const words = readReviewedWords(root, level, sources);
    const counter: Count = { sourceRows: words.length, core: 0, elective: 0, reuse: 0, excluded: 0 };
    for (const row of words) counter[row.decision] += 1;
    const additions = words.filter(({ decision }) => decision === "core" || decision === "elective");
    const pool = [...new Set(additions.map(({ meaning }) => meaning))]
      .filter((meaning) => !/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(meaning));
    const { content: base, ...copy } = original.courses[level];
    const modules = [...base.modules];
    for (const decision of ["core", "elective"] as const) {
      const group = new Map<string, ReviewedWord[]>();
      for (const row of additions.filter((item) => item.decision === decision)) {
        if (!group.has(row.volume)) group.set(row.volume, []);
        group.get(row.volume)!.push(row);
      }
      for (const [volume, rows] of [...group].sort(([a], [b]) => a.localeCompare(b))) {
        const id = `${level}-${decision === "core" ? "V" : "E"}${volume}-B`;
        const lessons = [];
        const blocks = Math.ceil(rows.length / 10);
        for (let index = 0; index < blocks; index += 1) {
          const units = rows.slice(Math.ceil(index * rows.length / blocks), Math.ceil((index + 1) * rows.length / blocks)).map((row) => {
            const key = identity(row.form, row.reading);
            if (vocabulary.has(key)) throw new Error(`复核同形同读词条：${row.source}「${row.form}」`);
            vocabulary.add(key);
            const context = contextFor(row);
            const reading = row.practice === "读音";
            const answers = [...new Set(row.reading.split(/[／/]/u).map((answer) => kana(answer.trim())))];
            if (reading && answers.some((answer) =>
              !/^[\p{Script=Hiragana}ー]+$/u.test(answer) || (context ?? row.form).includes(answer))) {
              throw new Error(`读音题答案或题面无效：${row.source}`);
            }
            const prompt = context
              ? `「${context}」中的「${row.form}」${reading ? "怎么读？请用平假名作答。" : "是什么意思？"}`
              : undefined;
            return addElective(level, { ...row, pos: cleanPos(row.pos), reminder: displayNote(row) },
              reading ? undefined : meaningOptions(row, pool), row.receipt, records,
              { importance: decision === "core" ? "normal" : "low", prompt, answers: reading ? answers : undefined });
          });
          lessons.push({ id: `${id}-L${String(index + 1).padStart(2, "0")}`, title: `第 ${Number(volume)} 册 · 第 ${index + 1} 组`,
            cards: units.map(({ card }) => card), questions: units.map(({ question }) => question) });
        }
        modules.push({ id, title: `${decision === "core" ? "核心" : "选修"}词汇增补第 ${Number(volume)} 册`, lessons });
      }
    }
    const content = N3CourseSchema.parse({ version: reviewedContentDigest([level, modules]), modules });
    const payload = { review: { status: "approved", ...copy }, content };
    records.push({ kind: "course", id: level.toLowerCase(), version: reviewedContentDigest(payload), payload });
    courses[level] = content;
    audit[level] = counter;
  }
  return { batch: createReviewedContentBatch(ADVANCED_CONTENT_BATCH_ID, [...sources], records), courses, audit };
}

function main() {
  const { values: { baseline, db } } = parseArgs({ options: { baseline: { type: "string" }, db: { type: "string" } } });
  if (!baseline || !db || resolve(baseline) === resolve(db)) throw new Error("请分别指定 --baseline 和新的 --db 路径。");
  const digest = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");
  const baselineSha256 = digest(baseline);
  const expected = JSON.parse(readFileSync("content-archive/advanced/manifest-r18.json", "utf8")).sha256;
  if (baselineSha256 !== expected) throw new Error("全量增补须使用已校验的 r18 内容基线。");
  const { batch, courses, audit } = buildCompleteAdvancedElectives(baseline);
  const inserted = writeAdvancedDatabase(db, batch);
  loadAdvancedCourses(db);
  const report = { batch: batch.version, baselineSha256, sha256: digest(db), records: batch.records.length, audit,
    courses: Object.fromEntries(advancedStudyLevels.map((level) => {
      const { modules, version } = courses[level];
      const lessons = modules.flatMap((module) => module.lessons);
      return [level, { version, modules: modules.length, lessons: lessons.length,
        cards: lessons.flatMap((lesson) => lesson.cards).length, questions: lessons.flatMap((lesson) => lesson.questions).length }];
    })) };
  writeFileSync(`${db}.manifest.json`, `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify({ ...report, inserted })}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
