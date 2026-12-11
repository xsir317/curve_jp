import { getAdvancedCourseLevels } from "./advanced-course.ts";
import { loadContent } from "./load.ts";
import { getN3CoursePackage, getN3FormalStudyCourse } from "./n3-course.ts";
import { getN4CoursePackage, verifyN4CourseAudio } from "./n4-course.ts";
import { resolveContentScope } from "./release-scope.ts";
import { configuredN5StudyCourse } from "../server/n5-study.ts";

const levels = ["N5", "N4", "N3", "N2", "N1"] as const;
type Level = typeof levels[number];

function requiredLevels(): readonly Level[] {
  if (resolveContentScope() !== "trial") return [];
  if (process.env.NODE_ENV === "production") return levels;

  const configured = process.env.CURVE_REQUIRED_COURSES;
  if (configured === undefined) return process.env.NODE_ENV === "development" ? levels : [];
  if (configured.trim() === "none") return [];
  const selected = new Set(configured.split(",").map((value) => value.trim()));
  const required = levels.filter((level) => selected.has(level));
  if (required.length !== selected.size) throw new Error("CURVE_REQUIRED_COURSES 仅接受 N5 至 N1 的逗号分隔列表或 none。");
  return required;
}

let verifiedN4Course: NonNullable<ReturnType<typeof getN4CoursePackage>>["course"] | undefined;

export function checkCourseContent(): readonly Level[] {
  const required = requiredLevels();
  const failures: string[] = [];
  function check(label: string, setting: string, mandatory: boolean, load: () => unknown) {
    try {
      if (!load() && mandatory) failures.push(`${label} 未加载（${setting}）`);
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : String(cause);
      failures.push(`${label} 校验失败（${setting}）：${detail}`);
    }
  }

  if (required.includes("N5")) {
    check("N5", "CURVE_N5_CONTENT_DIR / CURVE_REGULAR_MATERIAL=1", true,
      () => configuredN5StudyCourse(loadContent()));
  }
  if (required.includes("N4")) {
    check("N4", "CURVE_N4_CONTENT_DIR", true, () => {
      const pack = getN4CoursePackage();
      if (pack && verifiedN4Course !== pack.course) {
        verifyN4CourseAudio(pack);
        verifiedN4Course = pack.course;
      }
      return pack;
    });
  }
  check("N3", "CURVE_N3_CONTENT_DIR", required.includes("N3"),
    required.includes("N3") && process.env.NODE_ENV !== "production" ? () => getN3FormalStudyCourse() : () => getN3CoursePackage());

  const advanced = required.filter((level) => level === "N1" || level === "N2");
  check(advanced.join("、") || "N2、N1", "CURVE_ADVANCED_CONTENT_DB", advanced.length > 0,
    () => getAdvancedCourseLevels().length > 0);

  if (failures.length) throw new Error(`课程完整性检查失败：${failures.join("；")}`);
  return required;
}
