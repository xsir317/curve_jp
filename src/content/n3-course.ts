import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { KnowledgePointSchema } from "../domain/content.ts";
import { N3CourseSchema, type N3Course } from "../domain/n4-study.ts";
import { adaptLessonStudyCourse } from "./formal-study.ts";
import { resolveContentScope } from "./release-scope.ts";
import { reviewedContentDigest, type ReviewedRecord } from "./reviewed-content-db.ts";

export const N3_CONTENT_BATCH_ID = "n3-text-course";
export const N3_COURSE_RECORD_ID = "n3";
export const N3_COURSE_MANIFEST = "manifest.json";
export const N3_COURSE_SQLITE = "n3-reviewed-course.sqlite";
export const N3_COURSE_NOTICE = "NOTICE.md";
const digest = z.string().regex(/^[a-f0-9]{64}$/u);
export const N3CourseManifestSchema = z.strictObject({
  schemaVersion: z.literal(1),
  level: z.literal("N3"),
  status: z.literal("approved"),
  version: digest,
  batchVersion: digest,
  sqlite: z.strictObject({ path: z.literal(N3_COURSE_SQLITE), sha256: digest }),
  attribution: z.strictObject({ path: z.literal(N3_COURSE_NOTICE), sha256: digest }),
});
type N3CourseManifest = z.infer<typeof N3CourseManifestSchema>;
const storedCourse = z.strictObject({
  review: z.strictObject({ status: z.enum(["draft", "approved"]) }),
  content: N3CourseSchema,
});
const storedPoint = z.strictObject({
  review: z.object({ status: z.enum(["draft", "approved"]) }),
  content: KnowledgePointSchema,
});

export function n3StudyCourseRecord(input: N3Course, status: "draft" | "approved" = "draft"): ReviewedRecord {
  const payload = storedCourse.parse({ review: { status }, content: input });
  return { kind: "course", id: N3_COURSE_RECORD_ID, payload, version: reviewedContentDigest(payload) };
}

function checkApprovedBatch(database: DatabaseSync, version: string) {
  const extraBatch = database.prepare(`
    SELECT 1 FROM reviewed_content_batches WHERE id != ? OR version != ? LIMIT 1
  `).get(N3_CONTENT_BATCH_ID, version);
  if (extraBatch) throw new Error("N3 正式内容库须只包含一个已审核的课程批次。");
  const unapproved = database.prepare(`
    SELECT 1 FROM reviewed_content_records WHERE batch_id != ? OR batch_version != ?
      OR json_extract(payload, '$.review.status') IS NOT 'approved' LIMIT 1
  `).get(N3_CONTENT_BATCH_ID, version);
  if (unapproved) throw new Error("N3 正式内容库须只包含已审核的条目。");
}

function readCourse(file: string, manifest?: N3CourseManifest) {
  const database = new DatabaseSync(file, { readOnly: true });
  try {
    if (database.prepare("PRAGMA application_id").get()?.application_id !== 0x43555243) {
      throw new Error("N3 内容路径对应的文件不是 Curve 内容库。");
    }
    const row = database.prepare(`
      SELECT batch.version AS batch_version, record.version, record.payload
      FROM reviewed_content_batches AS batch LEFT JOIN reviewed_content_records AS record
        ON record.batch_id = batch.id AND record.batch_version = batch.version AND record.kind = 'course' AND record.id = ?
      WHERE batch.id = ? ORDER BY batch.rowid DESC LIMIT 1
    `).get(N3_COURSE_RECORD_ID, N3_CONTENT_BATCH_ID);
    if (typeof row?.payload !== "string" || typeof row.batch_version !== "string") throw new Error("N3 内容库缺少课程条目。");
    const payload: unknown = JSON.parse(row.payload);
    if (reviewedContentDigest(payload) !== row.version) throw new Error("N3 课程版本校验失败。");
    const { review, content } = storedCourse.parse(payload);
    if (manifest) {
      if (review.status !== "approved") throw new Error("N3 正式内容库须使用已审核的课程。");
      if (row.batch_version !== manifest.batchVersion) throw new Error("N3 正式内容库的批次版本与清单不一致。");
      if (content.version !== manifest.version) throw new Error("N3 正式内容库的课程版本与清单不一致。");
      checkApprovedBatch(database, manifest.batchVersion);
    } else if (review.status !== "draft") {
      throw new Error("N3 开发预览须使用草稿内容库。");
    }
    const knowledgePoints = database.prepare(`
      SELECT id, version, payload FROM reviewed_content_records
      WHERE batch_id = ? AND batch_version = ? AND kind = 'point' ORDER BY id
    `).all(N3_CONTENT_BATCH_ID, row.batch_version).map(({ id, version, payload }) => {
      const pointPayload: unknown = JSON.parse(String(payload));
      if (reviewedContentDigest(pointPayload) !== version) throw new Error(`N3 知识点版本校验失败：${id}。`);
      const point = storedPoint.parse(pointPayload);
      if (point.content.id !== id || point.review.status !== review.status) throw new Error(`N3 知识点编号或审核状态不符：${id}。`);
      return point.content;
    });
    return { course: content, formalCourse: adaptLessonStudyCourse("N3", content, {}, knowledgePoints) };
  } finally {
    database.close();
  }
}

export function loadN3Course(file: string): N3Course {
  return readCourse(file).course;
}

function fileFingerprint(file: string) {
  const stat = statSync(file, { bigint: true });
  if (!stat.isFile()) throw new Error("N3 内容路径须指向普通文件。");
  return `${stat.size}:${stat.ino}:${stat.mtimeNs}:${stat.ctimeNs}`;
}

function packageFiles(directory: string) {
  const root = realpathSync(resolve(directory));
  function packageFile(name: string) {
    const file = join(root, name);
    if (realpathSync(file) !== file) throw new Error(`N3 正式内容包文件须直接位于版本目录内：${name}。`);
    return file;
  }
  const manifest = packageFile(N3_COURSE_MANIFEST);
  const sqlite = packageFile(N3_COURSE_SQLITE);
  const notice = packageFile(N3_COURSE_NOTICE);
  if (["-wal", "-shm", "-journal"].some((suffix) => lstatSync(sqlite + suffix, { throwIfNoEntry: false }))) {
    throw new Error("N3 正式内容库须为独立 SQLite 文件，目录中不能存在附属文件。");
  }
  return { root, manifest, sqlite, notice, fingerprint: [manifest, sqlite, notice].map(fileFingerprint).join("|") };
}

function readPackage(files: ReturnType<typeof packageFiles>) {
  const manifest = N3CourseManifestSchema.parse(JSON.parse(readFileSync(files.manifest, "utf8")));
  const fileDigest = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");
  if (fileDigest(files.sqlite) !== manifest.sqlite.sha256 || fileDigest(files.notice) !== manifest.attribution.sha256) {
    throw new Error("N3 正式内容包的文件摘要与清单不一致。");
  }
  return { manifest, ...readCourse(files.sqlite, manifest) };
}

export function loadN3CoursePackage(directory: string) {
  return readPackage(packageFiles(directory));
}

let cachedPackage: { root: string; fingerprint: string; data: ReturnType<typeof readPackage> } | undefined;

export function getN3CoursePackage(env: NodeJS.ProcessEnv = process.env) {
  const directory = env.CURVE_N3_CONTENT_DIR?.trim();
  if (!directory || resolveContentScope(env.CURVE_CONTENT_SCOPE ?? "") !== "trial") return null;
  const files = packageFiles(directory);
  if (cachedPackage?.root !== files.root || cachedPackage.fingerprint !== files.fingerprint) {
    cachedPackage = { root: files.root, fingerprint: files.fingerprint, data: readPackage(files) };
  }
  return cachedPackage.data;
}

let cachedDraft: { file: string; fingerprint: string; data: ReturnType<typeof readCourse> } | undefined;

function getN3StudyContent(env: NodeJS.ProcessEnv) {
  const release = getN3CoursePackage(env);
  if (release) return release;
  const configured = env.CURVE_N3_CONTENT_DB?.trim();
  if (env.NODE_ENV === "production" || !configured) return null;
  const file = realpathSync(resolve(configured));
  const fingerprint = fileFingerprint(file);
  if (cachedDraft?.file !== file || cachedDraft.fingerprint !== fingerprint) {
    cachedDraft = { file, fingerprint, data: readCourse(file) };
  }
  return cachedDraft.data;
}

export function getN3Course(env: NodeJS.ProcessEnv = process.env): N3Course | null {
  return getN3StudyContent(env)?.course ?? null;
}

export function getN3FormalStudyCourse(env: NodeJS.ProcessEnv = process.env) {
  return getN3StudyContent(env)?.formalCourse ?? null;
}
