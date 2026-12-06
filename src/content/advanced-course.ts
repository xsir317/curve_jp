import { realpathSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { KnowledgePointSchema } from "../domain/content.ts";
import type { FormalStudyCourse } from "../domain/formal-study.ts";
import { N3CourseSchema } from "../domain/n4-study.ts";
import { adaptLessonStudyCourse } from "./formal-study.ts";
import { reviewedContentDigest } from "./reviewed-content-db.ts";

export const ADVANCED_CONTENT_BATCH_ID = "advanced-text-courses";
export const advancedStudyLevels = ["N2", "N1"] as const;
export type AdvancedStudyLevel = (typeof advancedStudyLevels)[number];
type AdvancedCourses = Record<AdvancedStudyLevel, FormalStudyCourse>;

const approvedRecord = z.object({ review: z.object({ status: z.literal("approved") }), content: z.unknown() });

export function loadAdvancedCourses(file: string): AdvancedCourses {
  const database = new DatabaseSync(file, { readOnly: true });
  try {
    if (database.prepare("PRAGMA application_id").get()?.application_id !== 0x43555243) {
      throw new Error("高级课程内容路径对应的文件不是 Curve 内容库。");
    }
    const batch = database.prepare(`
      SELECT version FROM reviewed_content_batches WHERE id = ? ORDER BY rowid DESC LIMIT 1
    `).get(ADVANCED_CONTENT_BATCH_ID);
    if (typeof batch?.version !== "string") throw new Error("高级课程内容库缺少课程批次。");
    const records = database.prepare(`
      SELECT kind, id, version, payload FROM reviewed_content_records
      WHERE batch_id = ? AND batch_version = ? ORDER BY id
    `).all(ADVANCED_CONTENT_BATCH_ID, batch.version);
    const courses = new Map<string, z.infer<typeof N3CourseSchema>>();
    const points: z.infer<typeof KnowledgePointSchema>[] = [];
    for (const { kind, id, version, payload } of records) {
      const value: unknown = JSON.parse(String(payload));
      if (reviewedContentDigest(value) !== version) throw new Error(`高级课程内容摘要不符：${id}。`);
      const parsed = approvedRecord.safeParse(value);
      if (!parsed.success) throw new Error(`高级课程内容须使用已审核的条目：${id}。`);
      if (kind === "course") courses.set(String(id), N3CourseSchema.parse(parsed.data.content));
      if (kind === "point") {
        const point = KnowledgePointSchema.parse(parsed.data.content);
        if (point.id !== id) throw new Error(`高级课程知识点编号不符：${id}。`);
        points.push(point);
      }
    }
    function formalCourse(level: AdvancedStudyLevel) {
      const course = courses.get(level.toLowerCase());
      if (!course) throw new Error(`高级课程内容库缺少 ${level} 课程。`);
      return adaptLessonStudyCourse(level, course, {}, points);
    }
    const n2 = formalCourse("N2");
    const n1 = formalCourse("N1");
    if (courses.size !== advancedStudyLevels.length) throw new Error("高级课程内容库只应包含 N2 和 N1 课程。");
    return { N2: n2, N1: n1 };
  } finally {
    database.close();
  }
}

const runtime = globalThis as typeof globalThis & {
  curveAdvancedCourses?: { file: string; fingerprint: string; courses: AdvancedCourses };
};

function getAdvancedCourses(env: NodeJS.ProcessEnv) {
  const configured = env.CURVE_ADVANCED_CONTENT_DB?.trim();
  if (env.NODE_ENV === "production" || !configured) return null;
  const file = realpathSync(resolve(configured));
  const stat = statSync(file, { bigint: true });
  if (!stat.isFile()) throw new Error("高级课程内容路径须指向普通文件。");
  const fingerprint = `${stat.size}:${stat.ino}:${stat.mtimeNs}:${stat.ctimeNs}`;
  const loaded = runtime.curveAdvancedCourses;
  if (loaded?.file === file && loaded.fingerprint === fingerprint) return loaded.courses;
  const courses = loadAdvancedCourses(file);
  runtime.curveAdvancedCourses = { file, fingerprint, courses };
  return courses;
}

export function getAdvancedFormalStudyCourse(level: AdvancedStudyLevel, env: NodeJS.ProcessEnv = process.env) {
  return getAdvancedCourses(env)?.[level] ?? null;
}

export function getAdvancedCourseLevels(env: NodeJS.ProcessEnv = process.env): readonly AdvancedStudyLevel[] {
  return getAdvancedCourses(env) ? advancedStudyLevels : [];
}
