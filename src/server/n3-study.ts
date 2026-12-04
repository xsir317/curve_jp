import type { DatabaseSync } from "node:sqlite";
import { getN3Course } from "../content/n3-course.ts";
import type { N3Course } from "../domain/n4-study.ts";
import { getDatabase } from "./database.ts";
import { CourseStudyService, type CourseStudyOptions } from "./n4-study.ts";

export { CourseStudyError as N3StudyError, lockedN4Study as lockedN3Study } from "./n4-study.ts";

export class N3StudyService extends CourseStudyService {
  constructor(database: DatabaseSync, course: N3Course, options: Omit<CourseStudyOptions, "audioVersions"> = {}) {
    super(database, "N3", course, options);
  }
}

let loaded: { course: N3Course; service: N3StudyService } | undefined;

export function getN3StudyService() {
  const course = getN3Course();
  if (!course) return null;
  if (loaded?.course !== course) {
    loaded = { course, service: new N3StudyService(getDatabase(), course) };
  }
  return loaded.service;
}
