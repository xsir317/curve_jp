import type { DatabaseSync } from "node:sqlite";
import { getN3FormalStudyCourse } from "../content/n3-course.ts";
import type { FormalStudyCourse } from "../domain/formal-study.ts";
import { startsAtOrAbove } from "../domain/learning-start.ts";
import type { N3Course } from "../domain/n4-study.ts";
import { readStartingLevel } from "./accounts.ts";
import { getDatabase } from "./database.ts";
import { CourseStudyService, type CourseStudyOptions } from "./formal-lesson-study.ts";
import { readFormalStudySession } from "./formal-study-store.ts";
import { getN4StudyService } from "./n4-study.ts";

export { CourseStudyError as N3StudyError, lockedCourseStudy as lockedN3Study } from "./formal-lesson-study.ts";

export class N3StudyService extends CourseStudyService {
  constructor(database: DatabaseSync, course: N3Course | FormalStudyCourse, options: Omit<CourseStudyOptions, "audioVersions"> = {}) {
    super(database, "N3", course, options);
  }
}

let loaded: { course: FormalStudyCourse; service: N3StudyService } | undefined;

export function getN3StudyService() {
  const course = getN3FormalStudyCourse();
  if (!course) return null;
  if (loaded?.course !== course) {
    const database = getDatabase();
    loaded = { course, service: new N3StudyService(database, course, { eligible: (user) =>
      process.env.NODE_ENV !== "production" || startsAtOrAbove(readStartingLevel(database, user), "N3") ||
      Boolean(readFormalStudySession(database, user, "N3")) ||
      (getN4StudyService()?.hasCompletedCurriculum(user) ?? false),
    }) };
  }
  return loaded.service;
}
