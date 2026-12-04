import { realpathSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { N3CourseSchema, type N3Course } from "../domain/n4-study.ts";
import { reviewedContentDigest, type ReviewedRecord } from "./reviewed-content-db.ts";

export const N3_CONTENT_BATCH_ID = "n3-text-course";
export const N3_COURSE_RECORD_ID = "n3";
const storedCourse = z.strictObject({
  review: z.strictObject({ status: z.literal("draft") }),
  content: N3CourseSchema,
});

export function n3StudyCourseRecord(input: N3Course): ReviewedRecord {
  const payload = storedCourse.parse({ review: { status: "draft" }, content: input });
  return { kind: "course", id: N3_COURSE_RECORD_ID, payload, version: reviewedContentDigest(payload) };
}

export function loadN3Course(file: string): N3Course {
  const database = new DatabaseSync(file, { readOnly: true });
  try {
    if (database.prepare("PRAGMA application_id").get()?.application_id !== 0x43555243) {
      throw new Error("N3 内容路径对应的文件不是 Curve 内容库。");
    }
    const row = database.prepare(`
      SELECT record.version, record.payload
      FROM reviewed_content_batches AS batch LEFT JOIN reviewed_content_records AS record
        ON record.batch_id = batch.id AND record.batch_version = batch.version AND record.kind = 'course' AND record.id = ?
      WHERE batch.id = ? ORDER BY batch.rowid DESC LIMIT 1
    `).get(N3_COURSE_RECORD_ID, N3_CONTENT_BATCH_ID);
    if (typeof row?.payload !== "string") throw new Error("N3 内容库缺少课程条目。");
    const payload: unknown = JSON.parse(row.payload);
    if (reviewedContentDigest(payload) !== row.version) throw new Error("N3 课程版本校验失败。");
    return storedCourse.parse(payload).content;
  } finally {
    database.close();
  }
}

let cached: { file: string; stat: string; course: N3Course } | undefined;

export function getN3Course(env: NodeJS.ProcessEnv = process.env): N3Course | null {
  const configured = env.CURVE_N3_CONTENT_DB?.trim();
  if (env.NODE_ENV === "production" || !configured) return null;
  const file = realpathSync(resolve(configured));
  const { size, ino, mtimeNs, ctimeNs } = statSync(file, { bigint: true });
  const stat = `${size}:${ino}:${mtimeNs}:${ctimeNs}`;
  if (cached?.file !== file || cached.stat !== stat) cached = { file, stat, course: loadN3Course(file) };
  return cached.course;
}
