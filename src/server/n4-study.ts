import type { DatabaseSync } from "node:sqlite";
import { getN4CoursePackage } from "../content/n4-course.ts";
import { startsAtOrAbove } from "../domain/learning-start.ts";
import type { N4Course } from "../domain/n4-study.ts";
import { readStartingLevel } from "./accounts.ts";
import { getDatabase } from "./database.ts";
import { CourseStudyService, type CourseStudyOptions } from "./formal-lesson-study.ts";
import { readFormalStudySession } from "./formal-study-store.ts";
import { getN5StudyService } from "./n5-study.ts";

export { CourseStudyService, CourseStudyError as N4StudyError, lockedCourseStudy as lockedN4Study } from "./formal-lesson-study.ts";

export class N4StudyService extends CourseStudyService {
  constructor(database: DatabaseSync, course: N4Course, options: CourseStudyOptions = {}) {
    super(database, "N4", course, options);
  }
}

let loaded: { course: N4Course; service: N4StudyService } | undefined;

export function getN4StudyService() {
  const pkg = getN4CoursePackage();
  if (!pkg) return null;
  const { course, audio } = pkg;
  if (loaded?.course !== course) {
    const database = getDatabase();
    loaded = { course, service: new N4StudyService(database, course, {
      audioVersions: audio, eligible: (user) => {
        const start = readStartingLevel(database, user);
        return startsAtOrAbove(start, "N4") ||
          (start !== undefined && Boolean(readFormalStudySession(database, user, "N4"))) ||
          (getN5StudyService()?.hasCompletedCurriculum(user) ?? false);
      },
    }) };
  }
  return loaded.service;
}
