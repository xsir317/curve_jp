import { createHash } from "node:crypto";
import { readFileSync, realpathSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { KnowledgePointSchema } from "../domain/content.ts";
import type { FormalStudyCourse, FormalStudyLevel, FormalStudyQuestion } from "../domain/formal-study.ts";
import { N3CourseSchema, type CourseCard, type N3Course, type N4Question } from "../domain/n4-study.ts";
import type { N4StudyStep } from "../domain/n4-study-session.ts";
import { adaptLessonStudyCourse } from "./formal-study.ts";
import { reviewedContentDigest } from "./reviewed-content-db.ts";

export const ADVANCED_CONTENT_BATCH_ID = "advanced-text-courses";
export const advancedStudyLevels = ["N2", "N1"] as const;
export type AdvancedStudyLevel = (typeof advancedStudyLevels)[number];
type CopyMetadata = { copyFrom?: string; choiceCopy?: Record<string, string[]> };
type AdvancedCourse = FormalStudyCourse & CopyMetadata;
type AdvancedCourses = Record<AdvancedStudyLevel, AdvancedCourse>;
type StoredCourse = { content: N3Course } & CopyMetadata;

const approvedRecord = z.object({ review: z.object({
  status: z.literal("approved"), copyFrom: z.string().regex(/^[a-f0-9]{64}$/u).optional(),
  choiceCopy: z.record(z.string(), z.array(z.string().min(1)).min(2)).optional(),
}), content: z.unknown() });

export function readAdvancedCourseContent(file: string) {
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
    const courses = new Map<string, StoredCourse>();
    const points: z.infer<typeof KnowledgePointSchema>[] = [];
    for (const { kind, id, version, payload } of records) {
      const value: unknown = JSON.parse(String(payload));
      if (reviewedContentDigest(value) !== version) throw new Error(`高级课程内容摘要不符：${id}。`);
      const parsed = approvedRecord.safeParse(value);
      if (!parsed.success) throw new Error(`高级课程内容须使用已审核的条目：${id}。`);
      if (kind === "course") {
        const { copyFrom, choiceCopy } = parsed.data.review;
        courses.set(String(id), { content: N3CourseSchema.parse(parsed.data.content),
          ...(copyFrom && { copyFrom }), ...(choiceCopy && { choiceCopy }) });
      }
      if (kind === "point") {
        const point = KnowledgePointSchema.parse(parsed.data.content);
        if (point.id !== id) throw new Error(`高级课程知识点编号不符：${id}。`);
        points.push(point);
      }
    }
    const n2 = courses.get("n2");
    const n1 = courses.get("n1");
    if (!n2 || !n1) throw new Error(`高级课程内容库缺少 ${n2 ? "N1" : "N2"} 课程。`);
    if (courses.size !== advancedStudyLevels.length) throw new Error("高级课程内容库只应包含 N2 和 N1 课程。");
    return { courses: { N2: n2, N1: n1 }, points };
  } finally {
    database.close();
  }
}

export function loadAdvancedCourses(file: string): AdvancedCourses {
  const { courses, points } = readAdvancedCourseContent(file);
  function adapt(level: AdvancedStudyLevel): AdvancedCourse {
    const { content, ...copy } = courses[level];
    return { ...adaptLessonStudyCourse(level, content, {}, points), ...copy };
  }
  return { N2: adapt("N2"), N1: adapt("N1") };
}

const runtime = globalThis as typeof globalThis & {
  curveAdvancedCourses?: { file: string; fingerprint: string; courses: AdvancedCourses };
};

function getAdvancedCourses(env: NodeJS.ProcessEnv) {
  const configured = env.CURVE_ADVANCED_CONTENT_DB?.trim();
  const production = env.NODE_ENV === "production";
  const digest = production ? env.CURVE_ADVANCED_CONTENT_SHA256?.trim() : undefined;
  if (production && (env.CURVE_CONTENT_SCOPE !== "trial" || (!configured && !digest))) return null;
  if (!configured) {
    if (digest) throw new Error("高级课程内容缺少 SQLite 路径。");
    return null;
  }
  if (production && (!digest || !/^[a-f0-9]{64}$/u.test(digest))) {
    throw new Error("高级课程内容缺少有效的 SHA-256 摘要。");
  }
  const file = realpathSync(resolve(configured));
  const stat = statSync(file, { bigint: true });
  if (!stat.isFile()) throw new Error("高级课程内容路径须指向普通文件。");
  const fingerprint = `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}:${digest ?? ""}`;
  const loaded = runtime.curveAdvancedCourses;
  if (loaded?.file === file && loaded.fingerprint === fingerprint) return loaded.courses;
  if (digest && createHash("sha256").update(readFileSync(file)).digest("hex") !== digest) {
    throw new Error("高级课程内容库 SHA-256 摘要不符。");
  }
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

type CopyIndex = { cards: Map<string, CourseCard>; questions: Map<string, FormalStudyQuestion> };
type SavedCopyQuestion = N4Question & { answerMode?: FormalStudyQuestion["answerMode"] };
const copyIndexes = new WeakMap<AdvancedCourse, CopyIndex>();

function cardTeaching({ id, kind, title, reading, pointIds, examples, audio }: CourseCard) {
  return { id, kind, title, reading, pointIds, examples, audio };
}

function questionGrading({ id, cardId, item, dimension, kind, options, accepted, answerMode, audio, audioClips,
  evidence }: SavedCopyQuestion) {
  return { id, cardId, item, dimension, kind, options: options?.toSorted(), accepted, answerMode, audio, audioClips, evidence };
}

export function canReplaceChoiceLabels(from: readonly string[], to: readonly string[]) {
  // A label still visible in an old browser must never pick a different option.
  return from.length === to.length && new Set(from).size === from.length && new Set(to).size === to.length &&
    from.every((label, index) => !to.includes(label) || to[index] === label);
}

function choiceLabels(oldLabels: string[] | undefined, saved: SavedCopyQuestion | undefined, edited: FormalStudyQuestion) {
  const newLabels = edited.options;
  if (!oldLabels || saved?.kind !== "choice" || !saved.options || edited.kind !== "choice" || !newLabels ||
    !canReplaceChoiceLabels(oldLabels, newLabels) ||
    !isDeepStrictEqual(saved.options.toSorted(), oldLabels.toSorted())) return;
  const labels = new Map(oldLabels.map((label, index) => [label, newLabels[index]]));
  const relabel = (label: string) => labels.get(label) ?? label;
  const options = saved.options.map(relabel);
  const translated = { ...saved, options, accepted: saved.accepted.map(relabel) };
  if (isDeepStrictEqual(questionGrading(translated), questionGrading(edited))) return { options, relabel };
}

export function presentAdvancedStudyCopy(level: FormalStudyLevel, version: string, step: N4StudyStep,
  savedQuestion?: SavedCopyQuestion, env: NodeJS.ProcessEnv = process.env): N4StudyStep {
  if (level !== "N1" && level !== "N2") return step;
  const course = getAdvancedFormalStudyCourse(level, env);
  if (!course?.copyFrom || course.version === version) return step;
  const checkedVersion = version === course.copyFrom;
  let copy = copyIndexes.get(course);
  if (!copy) {
    const lessons = course.modules.flatMap(({ lessons }) => lessons);
    copy = { cards: new Map(lessons.flatMap(({ cards }) => cards.map((card) => [card.id, card]))),
      questions: new Map(lessons.flatMap(({ questions }) => questions.map((question) => [question.id, question]))) };
    copyIndexes.set(course, copy);
  }
  if (step.kind === "card") {
    const edited = copy.cards.get(step.card.id);
    if (!edited || (!checkedVersion && !isDeepStrictEqual(cardTeaching(step.card), cardTeaching(edited)))) return step;
    const card = { ...step.card, explanation: edited.explanation };
    if (edited.zhTrap === undefined) delete card.zhTrap;
    else card.zhTrap = edited.zhTrap;
    return { ...step, card };
  }
  const edited = copy.questions.get(step.question.id);
  if (!edited) return step;
  const choices = choiceLabels(course.choiceCopy?.[edited.id], savedQuestion, edited);
  if (!checkedVersion && !choices && (!savedQuestion ||
    !isDeepStrictEqual(questionGrading(savedQuestion), questionGrading(edited)))) return step;
  const feedback = step.feedback && (step.feedback.correct || step.feedback.accepted)
    ? { ...step.feedback, message: edited.feedback,
      ...(choices && step.feedback.accepted && { accepted: step.feedback.accepted.map(choices.relabel) }),
    } : step.feedback;
  return { ...step, question: { ...step.question, prompt: edited.prompt, ...(choices && { options: choices.options }) },
    ...(feedback && { feedback }) };
}
