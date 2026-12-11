import { checkCourseContent } from "./course-readiness.ts";

try {
  const levels = checkCourseContent();
  console.log(levels.length ? `课程完整性检查通过：${levels.join("、")}` : "当前内容范围的课程检查通过。");
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
