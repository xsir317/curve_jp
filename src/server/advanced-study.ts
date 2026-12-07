import { getAdvancedFormalStudyCourse, presentAdvancedStudyCopy, type AdvancedStudyLevel } from "../content/advanced-course.ts";
import { isAdvancedElectiveCard, type FormalStudyCourse } from "../domain/formal-study.ts";
import { startsAtOrAbove } from "../domain/learning-start.ts";
import { readStartingLevel } from "./accounts.ts";
import { getDatabase } from "./database.ts";
import { CourseStudyService } from "./formal-lesson-study.ts";
import { readFormalStudyCompletions, readFormalStudySession } from "./formal-study-store.ts";
import { getN3StudyService } from "./n3-study.ts";

const loaded = new Map<AdvancedStudyLevel, { course: FormalStudyCourse; service: CourseStudyService }>();

export function getAdvancedStudyService(level: AdvancedStudyLevel): CourseStudyService | null {
  const course = getAdvancedFormalStudyCourse(level);
  if (!course) return null;
  const existing = loaded.get(level);
  if (existing?.course === course) return existing.service;
  const database = getDatabase();
  const service = new CourseStudyService(database, level, course, { presentStep: presentAdvancedStudyCopy, eligible: (user) => {
    if (startsAtOrAbove(readStartingLevel(database, user), level) || readFormalStudySession(database, user, level)) return true;
    if (level === "N2") return getN3StudyService()?.hasCompletedCurriculum(user) ?? false;
    const coreLessons = getAdvancedFormalStudyCourse("N2")?.modules
      .filter(({ id }) => !/^N2-[XK]\d{2}$/u.test(id)).flatMap(({ lessons }) => lessons)
      .filter(({ cards }) => cards.some((card) => !isAdvancedElectiveCard(card))) ?? [];
    if (!coreLessons.length) return false;
    const completed = readFormalStudyCompletions(database, user, "N2");
    return coreLessons.every(({ id }) => completed.has(id));
  } });
  loaded.set(level, { course, service });
  return service;
}
