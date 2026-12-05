import { getAdvancedFormalStudyCourse, type AdvancedStudyLevel } from "../content/advanced-course.ts";
import type { FormalStudyCourse } from "../domain/formal-study.ts";
import { startsAtOrAbove } from "../domain/learning-start.ts";
import { readStartingLevel } from "./accounts.ts";
import { getDatabase } from "./database.ts";
import { CourseStudyService } from "./formal-lesson-study.ts";
import { readFormalStudySession } from "./formal-study-store.ts";
import { getN3StudyService } from "./n3-study.ts";

const loaded = new Map<AdvancedStudyLevel, { course: FormalStudyCourse; service: CourseStudyService }>();

export function getAdvancedStudyService(level: AdvancedStudyLevel): CourseStudyService | null {
  const course = getAdvancedFormalStudyCourse(level);
  if (!course) return null;
  const existing = loaded.get(level);
  if (existing?.course === course) return existing.service;
  const database = getDatabase();
  const service = new CourseStudyService(database, level, course, { eligible: (user) => {
    if (startsAtOrAbove(readStartingLevel(database, user), level) || readFormalStudySession(database, user, level)) return true;
    const prior = level === "N2" ? getN3StudyService() : getAdvancedStudyService("N2");
    return prior?.hasCompletedCurriculum(user) ?? false;
  } });
  loaded.set(level, { course, service });
  return service;
}
