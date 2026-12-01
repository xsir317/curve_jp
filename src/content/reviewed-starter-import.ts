import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { NonBlankText } from "../domain/fields.ts";
import type { Material, StarterLesson } from "../domain/content.ts";
import { gradeSentence } from "../server/starter-study.ts";
import type { ContentCatalog } from "./load.ts";
import type { createN5Segmenter } from "./n5-segmentation.ts";

const sha256 = z.string().regex(/^[0-9a-f]{64}$/u);
const ReviewSchema = z.strictObject({
  format: z.literal(1),
  batch: NonBlankText,
  sources: z.array(NonBlankText).min(1),
  textReviewers: z.array(NonBlankText).min(1),
  audioReviewers: z.array(NonBlankText).min(1),
  supportVersion: sha256,
  lessons: z.array(z.strictObject({ id: NonBlankText, version: sha256 })).min(1),
  materials: z.array(z.strictObject({ id: NonBlankText, version: sha256, audioSha256: sha256 })).min(1),
  answers: z.array(z.strictObject({ lesson: NonBlankText, kind: z.enum(["dictation", "substitution"]),
    material: NonBlankText, kana: NonBlankText, romaji: NonBlankText, writing: NonBlankText, rejects: NonBlankText })).min(1),
});

type ReviewedRecord = { kind: "lesson" | "material" | "answer" | "knowledge" | "explanation"; id: string; version: string; payload: unknown };
type ReviewedStarterBatch = { id: string; version: string; sources: string[]; records: ReviewedRecord[] };

function digest(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function materialVersion({ id, kind, text, reading, zh, audio, items, domain, source }: Material) {
  return digest([id, kind, text, reading, zh, audio ?? null, items, domain, source]);
}

export function lessonVersion({ id, title, dialogue, targets, dictation, substitution, readingPrompts, grammarReview }: StarterLesson) {
  return digest([id, title, dialogue, targets, dictation, substitution, readingPrompts ?? {}, grammarReview ?? []]);
}

function uniqueBy<T>(values: T[], key: (value: T) => string, label: string) {
  const result = new Map(values.map((value) => [key(value), value]));
  if (result.size !== values.length) throw new Error(`重复的${label}`);
  return result;
}

export function validateStarterBatch(catalog: ContentCatalog, input: unknown,
  audioBytes: (path: string) => Uint8Array, segment: Awaited<ReturnType<typeof createN5Segmenter>>): ReviewedStarterBatch {
  const review = ReviewSchema.parse(input);
  const catalogLessons = new Map(catalog.starterLessons.map((lesson) => [lesson.id, lesson]));
  const catalogMaterials = new Map(catalog.materials.map((material) => [material.id, material]));
  const catalogItems = new Map(catalog.knowledgePoints.map((item) => [item.id, item]));
  const catalogExplanations = new Map(catalog.explanations.map((explanation) => [explanation.id, explanation]));
  const approvedLessons = uniqueBy(review.lessons, ({ id }) => id, "课程审核");
  const approvedMaterials = uniqueBy(review.materials, ({ id }) => id, "语料审核");
  const approvedAnswers = uniqueBy(review.answers, ({ lesson, kind }) => `${lesson}:${kind}`, "作答审核");
  const materialIds = new Set<string>();
  const itemIds = new Set<string>();
  const explanationIds = new Set<string>();
  const records: ReviewedRecord[] = [];
  const add = (kind: ReviewedRecord["kind"], id: string, payload: unknown) => records.push({ kind, id, payload, version: digest(payload) });

  for (const { id, version } of approvedLessons.values()) {
    const lesson = catalogLessons.get(id);
    if (!lesson || lessonVersion(lesson) !== version) throw new Error(`课程版本不匹配 ${id}`);
    for (const material of [...lesson.dialogue, lesson.dictation, lesson.substitution]) materialIds.add(material);
    lesson.targets.forEach((id) => itemIds.add(id));
    add("lesson", id, { lesson, contentVersion: version, reviewers: review.textReviewers });
    for (const kind of ["dictation", "substitution"] as const) {
      const key = `${id}:${kind}`;
      const answer = approvedAnswers.get(key);
      const material = catalogMaterials.get(lesson[kind]);
      if (!answer || answer.material !== material?.id) throw new Error(`缺少作答审核 ${key}`);
      if (![answer.kana, answer.romaji, answer.writing].every((raw) => gradeSentence(material, raw)) ||
        gradeSentence(material, answer.rejects)) throw new Error(`作答判分与审核不一致 ${key}`);
      add("answer", key, { ...answer, materialVersion: materialVersion(material), reviewers: review.textReviewers });
    }
  }

  if (approvedAnswers.size !== approvedLessons.size * 2) throw new Error("作答审核含批次之外的条目");
  for (const id of materialIds) {
    const material = catalogMaterials.get(id);
    const approval = approvedMaterials.get(id);
    if (!material || !approval || materialVersion(material) !== approval.version) throw new Error(`语料正文版本不匹配 ${id}`);
    if (!material.audio || !/^audio\/n5\/[a-z0-9._-]+\.mp3$/u.test(material.audio) ||
      createHash("sha256").update(audioBytes(material.audio)).digest("hex") !== approval.audioSha256) {
      throw new Error(`录音指纹不匹配 ${id}`);
    }
    const unresolved = segment(material.text).filter(({ status }) =>
      status === "outside" || status === "unknown" || status === "reading");
    if (unresolved.length) throw new Error(`分词待复核 ${id}：${unresolved.map(({ surface }) => surface).join("、")}`);
    material.items.forEach((item) => itemIds.add(item));
    add("material", id, {
      material: { ...material, review: { status: "approved", reviewers: review.textReviewers } },
      contentVersion: approval.version,
      audioSha256: approval.audioSha256,
      audioReviewers: review.audioReviewers,
    });
  }

  if (approvedMaterials.size !== materialIds.size) throw new Error("语料审核含批次之外的条目");
  for (const id of itemIds) {
    const item = catalogItems.get(id);
    if (!item || !item.levels.includes("N5")) throw new Error(`知识点悬空或超出 N5 ${id}`);
    if (item.explanation_id) explanationIds.add(item.explanation_id);
    add("knowledge", id, { item, reviewers: review.textReviewers });
  }
  for (const id of explanationIds) {
    const explanation = catalogExplanations.get(id);
    if (!explanation) throw new Error(`讲解悬空 ${id}`);
    add("explanation", id, { explanation, reviewers: review.textReviewers });
  }

  records.sort((a, b) => a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const supportingText = records.filter(({ kind }) => kind === "knowledge" || kind === "explanation")
    .map(({ kind, id, payload }) => [kind, id, payload]);
  if (digest(supportingText) !== review.supportVersion) throw new Error("知识点或讲解正文版本不匹配");
  const sources = review.sources;
  return { id: review.batch, version: digest([sources, records.map(({ kind, id, version }) => [kind, id, version])]), sources, records };
}

const contentApplicationId = 0x43555243;

export function importStarterBatch(database: DatabaseSync, batch: ReviewedStarterBatch) {
  database.exec("BEGIN IMMEDIATE");
  try {
    const applicationId = database.prepare("PRAGMA application_id").get()?.application_id;
    const existingObjects = database.prepare("SELECT 1 FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' LIMIT 1").get();
    if (applicationId !== contentApplicationId && (applicationId !== 0 || existingObjects)) {
      throw new Error("目标不是 Curve 内容库；请选择单独的内容 SQLite 文件。");
    }
    database.exec(`
      PRAGMA application_id = ${contentApplicationId};
      CREATE TABLE IF NOT EXISTS reviewed_content_batches (
        id TEXT NOT NULL, version TEXT NOT NULL, sources TEXT NOT NULL, PRIMARY KEY (id, version)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS reviewed_content_records (
        batch_id TEXT NOT NULL, batch_version TEXT NOT NULL, kind TEXT NOT NULL,
        id TEXT NOT NULL, version TEXT NOT NULL, payload TEXT NOT NULL,
        PRIMARY KEY (batch_id, batch_version, kind, id),
        FOREIGN KEY (batch_id, batch_version) REFERENCES reviewed_content_batches(id, version)
      ) STRICT;
    `);
    const { changes } = database.prepare(`INSERT INTO reviewed_content_batches (id, version, sources)
      VALUES (?, ?, ?) ON CONFLICT (id, version) DO NOTHING`).run(batch.id, batch.version, JSON.stringify(batch.sources));
    if (changes > 0) {
      const add = database.prepare("INSERT INTO reviewed_content_records VALUES (?, ?, ?, ?, ?, ?)");
      for (const { kind, id, version, payload } of batch.records) {
        add.run(batch.id, batch.version, kind, id, version, JSON.stringify(payload));
      }
    }
    database.exec("COMMIT");
    return changes > 0 ? batch.records.length : 0;
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}
