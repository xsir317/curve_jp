import { applyReviewedQuestion, questionReceipt, questionSources, reviewedQuestions } from "./reviewed-questions.ts";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { ADVANCED_CONTENT_BATCH_ID, advancedStudyLevels, loadAdvancedCourses, readAdvancedCourseContent,
  type AdvancedStudyLevel } from "../src/content/advanced-course.ts";
import { createReviewedContentBatch, reviewedContentDigest, reviewedTextRecord,
  type ReviewedRecord } from "../src/content/reviewed-content-db.ts";
import { ExplanationSchema, KnowledgePointSchema } from "../src/domain/content.ts";
import { N3CourseSchema, type N3Card, type N3Course, type N3Question } from "../src/domain/n4-study.ts";
import { writeAdvancedDatabase } from "./build-advanced-courses.ts";

const approved = {
  N2: [
    { first: 1, last: 3, count: 40, receipt: "2026-12-07-n2-electives-04-06-review.md" },
    { first: 4, last: 6, count: 58, receipt: "2026-12-07-n2-electives-04-09-recheck.md" },
    { first: 7, last: 9, count: 61, receipt: "2026-12-07-n2-electives-04-09-recheck.md" },
  ],
  N1: [
    { first: 1, last: 4, count: 82, receipt: "2026-12-07-n1-electives-01-16-recheck.md" },
    { first: 5, last: 8, count: 76, receipt: "2026-12-07-n1-electives-01-16-recheck.md" },
    { first: 9, last: 12, count: 60, receipt: "2026-12-07-n1-electives-01-16-recheck.md" },
    { first: 13, last: 16, count: 80, receipt: "2026-12-07-n1-electives-01-16-recheck.md" },
  ],
} satisfies Record<AdvancedStudyLevel, { first: number; last: number; count: number; receipt: string }[]>;

// Every option is a gloss from these approved drafts. Separate similar meanings such as
// 「だぶだぶ」 and 「ぶかぶか」 so that a question has one defensible answer.
const meaningGroups = {
  N2: [
    ["オルガン", "コンクール", "スカーフ", "セメント"],
    ["車輪", "チョーク", "バケツ", "ファスナー"],
    ["ブラウス", "ブローチ", "ペンチ", "レジャー"],
    ["しゃぶる", "ちぎる", "はきはき", "みっともない"],
    ["どっと", "のろのろ", "せっせと", "めっきり"],
  ],
  N1: [
    ["アクセル", "アマチュア", "アルカリ", "アルミ"],
    ["アンコール", "カクテル", "カルテ", "ガイドブック"],
    ["ガレージ", "クレーン", "コンテスト", "コンパス"],
    ["ジャンパー", "ストライキ", "ストロー", "セレモニー"],
    ["タイル", "ダース", "チャイム", "チームワーク"],
    ["デコレーション", "ドリル", "ナイター", "ナプキン"],
    ["ハンガー", "バッジ", "ブザー", "ホース"],
    ["パンク", "レギュラー", "レントゲン", "ばてる"],
    ["あべこべ", "おどおど", "がっくり", "きっかり"],
    ["エレガント", "しぶとい", "びっしょり", "だぶだぶ"],
    ["げっそり", "シック", "ぶかぶか", "ロマンチック"],
  ],
} satisfies Record<AdvancedStudyLevel, string[][]>;

export type ElectiveRow = {
  source: string; sourceId: string; form: string; reading: string; pos: string;
  meaning: string; practice: "读音" | "词义识别"; reminder: string;
};

function readVolume(root: string, source: string): ElectiveRow[] {
  return readFileSync(resolve(root, source), "utf8").split(/\r?\n/u).flatMap((line, index) => {
    const row = /^\| `([a-f0-9]{10})` \|/u.exec(line);
    if (!row) return [];
    const [form, reading, pos, meaning, practice, reminder, ...extra] =
      line.split("|").slice(2, -1).map((field) => field.trim());
    const location = `${source}#L${index + 1}`;
    if (!form || !reading || !pos || !meaning || !reminder || extra.length ||
        (practice !== "读音" && practice !== "词义识别")) {
      throw new Error(`${location} 的选修词条字段不全或题型无效。`);
    }
    if (practice === "读音" && (!/^[\p{Script=Hiragana}ー]+$/u.test(reading) || form.includes(reading))) {
      throw new Error(`${location} 的读音题须使用平假名答案，且词形不得显示完整答案。`);
    }
    return [{ source: location, sourceId: row[1], form, reading, pos, meaning, practice,
      reminder: reminder === "—" ? "" : reminder }];
  });
}

function choiceOptions(level: AdvancedStudyLevel, rows: ElectiveRow[]) {
  const choices = rows.filter(({ practice }) => practice === "词义识别");
  const byForm = new Map(choices.map((row) => [row.form, row]));
  const options = new Map<string, string[]>();
  for (const forms of meaningGroups[level]) {
    const members = forms.map((form) => {
      const row = byForm.get(form);
      if (!row || options.has(form)) throw new Error(`${level} 的「${form}」在词义选项组中缺失或重复。`);
      return row;
    });
    const meanings = members.map(({ meaning }) => meaning);
    if (new Set(meanings).size !== 4) throw new Error(`${level} 词义选项有重复文字。`);
    for (const { form } of members) options.set(form, meanings);
  }
  if (options.size !== choices.length) throw new Error(`${level} 有词义识别题未分配选项。`);
  return options;
}

export function addElective(level: AdvancedStudyLevel, row: ElectiveRow, options: string[] | undefined, receipt: string,
  records: ReviewedRecord[], settings?: { importance: "normal" | "low"; prompt?: string; answers?: string[] }):
  { card: N3Card; question: N3Question } {
  const id = `w.openjlpt.${row.sourceId}`;
  const explanationId = `exp.openjlpt.${row.sourceId}`;
  const card: N3Card = { id: `card.openjlpt.${row.sourceId}`, kind: "vocabulary", title: row.form, reading: row.reading,
    explanation: [row.meaning, row.reminder].filter(Boolean).join("\n"), pointIds: [id],
    importance: settings?.importance ?? "low", examples: [] };
  const reading = row.practice === "读音";
  const question: N3Question = applyReviewedQuestion({
    id: `q.openjlpt.${row.sourceId}`, cardId: card.id, item: id, kind: reading ? "reading" : "choice",
    dimension: reading ? "读音" : "知义",
    prompt: settings?.prompt ?? (reading ? `请用平假名写出「${row.form}」的读音。` : `「${row.form}」是什么意思？`),
    accepted: settings?.answers ?? [reading ? row.reading : row.meaning], ...(options && { options }),
    feedback: reading ? `「${row.form}」读作「${row.reading}」。` : `「${row.form}」指${row.meaning}。`,
  });
  const point = KnowledgePointSchema.parse({
    id, levels: [level], type: "word", form: row.form, reading: row.reading, sense: row.meaning, usage: [row.pos],
    corpus_freq: {}, relations: { prereq: [], confusable: [] }, zh_relation: "无对应", explanation_id: explanationId,
  });
  const explanation = ExplanationSchema.parse({ id: explanationId, body: card.explanation, examples: [], contrasts: [] });
  for (const record of [
    { kind: "point", id, content: point },
    { kind: "card", id: card.id, content: card },
    { kind: "explanation", id: explanationId, content: explanation },
    { kind: "exercise", id: question.id, content: { ...question, sourceTargets: [row.sourceId], materials: [], materialSentences: [] } },
  ]) {
    const revised = record.kind === "exercise" && reviewedQuestions.has(record.id);
    records.push(reviewedTextRecord({ ...record, source: row.source, reviewVersion: revised ? questionReceipt : receipt,
      note: revised ? "按原题号采用审定题面、判分与反馈。" : settings?.importance === "normal" ? "采用已审核心词条及其读音或义项。" :
        "采用已审选修词条；练习使用已审读音或义项按统一题面编排。" }));
  }
  return { card, question };
}

export function loadElectiveBaseline(baseline: string) {
  const original = readAdvancedCourseContent(baseline);
  const database = new DatabaseSync(baseline, { readOnly: true });
  const records: ReviewedRecord[] = [];
  const sources = new Set<string>(questionSources);
  try {
    const stored = database.prepare("SELECT version, sources FROM reviewed_content_batches WHERE id = ? ORDER BY rowid DESC LIMIT 1")
      .get(ADVANCED_CONTENT_BATCH_ID);
    for (const source of JSON.parse(String(stored?.sources)) as string[]) sources.add(source);
    for (const { kind, id, version, payload } of database.prepare(`
      SELECT kind, id, version, payload FROM reviewed_content_records
      WHERE batch_id = ? AND batch_version = ? AND kind != 'course' ORDER BY rowid
    `).all(ADVANCED_CONTENT_BATCH_ID, String(stored?.version))) {
      records.push({ kind: String(kind), id: String(id), version: String(version), payload: JSON.parse(String(payload)) });
    }
  } finally {
    database.close();
  }
  return { original, records, sources };
}

export function buildAdvancedElectives(baseline: string, root = process.cwd()) {
  const { original, records, sources } = loadElectiveBaseline(baseline);
  const knownForms = new Set(advancedStudyLevels.flatMap((level) =>
    original.courses[level].content.modules.flatMap(({ lessons }) =>
      lessons.flatMap(({ cards }) => cards.filter(({ kind }) => kind === "vocabulary").map(({ title }) => title)))));
  const courses = {} as Record<AdvancedStudyLevel, N3Course>;
  for (const level of advancedStudyLevels) {
    const volumes = approved[level].flatMap(({ first, last, count, receipt }) => {
      const review = `docs/reviews/${receipt}`;
      readFileSync(resolve(root, review));
      sources.add(review);
      const group = Array.from({ length: last - first + 1 }, (_, index) => {
        const volume = String(first + index).padStart(2, "0");
        const source = `docs/content-staging/${level.toLowerCase()}/electives/${volume}-a.md`;
        sources.add(source);
        return { volume, review, rows: readVolume(root, source) };
      });
      if (group.reduce((sum, { rows }) => sum + rows.length, 0) !== count) {
        throw new Error(`${level} 第 ${first}–${last} 册与已审条数不一致。`);
      }
      return group;
    });
    const options = choiceOptions(level, volumes.flatMap(({ rows }) => rows));
    const additions = volumes.map(({ volume, review, rows }) => {
      const id = `${level}-E${volume}-A`;
      const groupCount = Math.ceil(rows.length / 10);
      const lessons = Array.from({ length: groupCount }, (_, index) => {
        const start = Math.ceil(index * rows.length / groupCount);
        const end = Math.ceil((index + 1) * rows.length / groupCount);
        const units = rows.slice(start, end).map((row) => {
          if (knownForms.has(row.form)) throw new Error(`${row.source} 的「${row.form}」须先核对已有词卡归属。`);
          knownForms.add(row.form);
          return addElective(level, row, options.get(row.form), review, records);
        });
        return { id: `${id}-L${String(index + 1).padStart(2, "0")}`, title: `第 ${Number(volume)} 册 · 第 ${index + 1} 组`,
          cards: units.map(({ card }) => card), questions: units.map(({ question }) => question) };
      });
      return { id, title: `选修词汇第 ${Number(volume)} 册`, lessons };
    });
    const { content: base, ...copy } = original.courses[level];
    const modules = [...base.modules, ...additions];
    const content = N3CourseSchema.parse({ version: reviewedContentDigest([level, modules]), modules });
    const payload = { review: { status: "approved", ...copy }, content };
    records.push({ kind: "course", id: level.toLowerCase(), version: reviewedContentDigest(payload), payload });
    courses[level] = content;
  }
  return { batch: createReviewedContentBatch(ADVANCED_CONTENT_BATCH_ID, [...sources], records), courses };
}

function digest(file: string) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

function main() {
  const { values: { baseline, db } } = parseArgs({ options: { baseline: { type: "string" }, db: { type: "string" } } });
  if (!baseline || !db || resolve(baseline) === resolve(db)) throw new Error("请分别指定 --baseline 和新的 --db 路径。");
  const expected = JSON.parse(readFileSync("content-archive/advanced/manifest-r17.json", "utf8")).sha256;
  const baselineSha256 = digest(baseline);
  if (baselineSha256 !== expected) throw new Error("选修首批须使用已校验的 r17 内容基线。");
  const { batch, courses } = buildAdvancedElectives(baseline);
  const inserted = writeAdvancedDatabase(db, batch);
  loadAdvancedCourses(db);
  const report = { batch: batch.version, baselineSha256, sha256: digest(db), records: batch.records.length,
    courses: Object.fromEntries(advancedStudyLevels.map((level) => {
      const { version, modules } = courses[level];
      const lessons = modules.flatMap((module) => module.lessons);
      const electiveLessons = modules.filter(({ id }) => id.startsWith(`${level}-E`)).flatMap((module) => module.lessons);
      return [level, { version, modules: modules.length, lessons: lessons.length,
        cards: lessons.flatMap(({ cards }) => cards).length, questions: lessons.flatMap(({ questions }) => questions).length,
        newElectiveLessons: electiveLessons.length, newElectiveCards: electiveLessons.flatMap(({ cards }) => cards).length }];
    })) };
  writeFileSync(`${db}.manifest.json`, `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify({ ...report, inserted })}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
