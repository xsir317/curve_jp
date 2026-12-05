import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import archived from "../content-archive/n3/manifest-r1.json" with { type: "json" };
import { loadN3CoursePackage } from "../src/content/n3-course.ts";
import { isFormalReviewQuestionEligible } from "../src/domain/formal-review-evidence.ts";

const [directory, output] = process.argv.slice(2);
if (!directory || !output || process.argv.length !== 4) {
  throw new Error("用法：node tools/export-n3-r1-evidence-exclusions.ts <正式 r1 内容目录> <新建清单路径>");
}
const { manifest, course } = loadN3CoursePackage(directory);
assert.deepEqual(manifest, archived, "只从可核对摘要的 N3 r1 正式包生成清单。");
const excluded = course.modules.flatMap(({ lessons }) => lessons.flatMap(({ questions }) =>
  questions.filter((question) => !isFormalReviewQuestionEligible(question)).map(({ id }) => id))).sort();
assert.equal(excluded.length, 1450);
assert.equal(new Set(excluded).size, excluded.length);
const data = { contentVersion: manifest.version, questionIds: excluded };
writeFileSync(output, `${JSON.stringify(data, null, 2)}\n`, { flag: "wx" });
console.log(`N3 r1 直译证据清单：${excluded.length} 道题，课程版本 ${manifest.version}`);
