import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { ADVANCED_CONTENT_BATCH_ID, advancedStudyLevels, loadAdvancedCourses } from "../src/content/advanced-course.ts";
import { loadN3CoursePackage } from "../src/content/n3-course.ts";
import { createReviewedContentBatch, reviewedContentDigest, type ReviewedRecord } from "../src/content/reviewed-content-db.ts";
import type { N3Question } from "../src/domain/n4-study.ts";
import { buildAdvancedContent, writeAdvancedDatabase } from "./build-advanced-courses.ts";
import { loadElectiveBaseline } from "./build-advanced-electives.ts";

const { values: { baseline, n3, db } } = parseArgs({
  options: { baseline: { type: "string" }, n3: { type: "string" }, db: { type: "string" } },
});
if (!baseline || !n3 || !db || existsSync(db) || existsSync(`${db}.manifest.json`)) {
  throw new Error("请指定 --baseline、--n3 和新的 --db 路径。");
}
const sha256 = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");
const baselineSha256 = sha256(baseline);
if (baselineSha256 !== JSON.parse(readFileSync("content-archive/advanced/manifest-r19.json", "utf8")).sha256) {
  throw new Error("高级语法题修订须以已校验的 r19 完整包为基线。");
}
const receipt = "docs/reviews/2026-12-18-n3-n1-grammar-revisions-review.md";
const { original, records, sources } = loadElectiveBaseline(baseline);
const authored = buildAdvancedContent(process.cwd(), { n3: loadN3CoursePackage(n3).formalCourse });
const replacements = new Map<string, ReviewedRecord>();
const authoredRecords = new Map(authored.batch.records.filter(({ kind }) => kind === "exercise").map((record) => [record.id, record]));
const courseRecords: ReviewedRecord[] = [];
const report = [];
const unchangedIdentity = (question: N3Question) =>
  [question.id, question.cardId, question.item, question.dimension, question.evidence];

for (const level of advancedStudyLevels) {
  const base = original.courses[level].content;
  const revisedLessons = new Map(authored.courses[level].modules.flatMap(({ lessons }) => lessons.map((lesson) => [lesson.id, lesson])));
  let changed = 0;
  let checked = 0;
  const modules = base.modules.map((module) => ({
    ...module, lessons: module.lessons.map((lesson) => {
      const grammarCards = new Set(lesson.cards.filter(({ kind }) => kind === "grammar").map(({ id }) => id));
      const incoming = new Map(revisedLessons.get(lesson.id)?.questions.map((question) => [question.id, question]));
      return { ...lesson, questions: lesson.questions.map((previous) => {
        if (!grammarCards.has(previous.cardId)) return previous;
        checked++;
        const next = incoming.get(previous.id);
        if (!next || reviewedContentDigest(unchangedIdentity(previous)) !== reviewedContentDigest(unchangedIdentity(next))) {
          throw new Error(`题号、课次或考查身份不符：${previous.id}`);
        }
        if (reviewedContentDigest(previous) === reviewedContentDigest(next)) return previous;
        const record = authoredRecords.get(next.id);
        if (!record || !records.some(({ kind, id }) => kind === "exercise" && id === next.id)) {
          throw new Error(`缺少练习记录：${next.id}`);
        }
        const stored = record.payload as { review: Record<string, unknown>; content: unknown };
        const payload = { ...stored, review: { ...stored.review, version: receipt, note: "语法练习题面与判分复核修订" } };
        replacements.set(next.id, { ...record, payload, version: reviewedContentDigest(payload) });
        changed++;
        return next;
      }) };
    }),
  }));
  if (!changed) throw new Error(`${level} 没有读到语法题修订。`);
  const content = { ...base, modules, version: reviewedContentDigest([level, modules]) };
  // Existing sessions carry the original prompt and grading. Do not register a display-copy alias.
  const payload = { review: { status: "approved", version: receipt }, content };
  courseRecords.push({ kind: "course", id: level.toLowerCase(), payload, version: reviewedContentDigest(payload) });
  report.push({ level, checked, changed, version: content.version, lessons: modules.flatMap(({ lessons }) => lessons).length });
}

sources.add(receipt);
const batch = createReviewedContentBatch(ADVANCED_CONTENT_BATCH_ID, [...sources],
  [...records.map((record) => record.kind === "exercise" ? replacements.get(record.id) ?? record : record), ...courseRecords]);
writeAdvancedDatabase(db, batch);
loadAdvancedCourses(db);
const manifest = { baselineSha256, sha256: sha256(db), batch: batch.version, records: batch.records.length, courses: report };
writeFileSync(`${db}.manifest.json`, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(manifest);
