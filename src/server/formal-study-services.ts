import { presentAdvancedStudyCopy } from "../content/advanced-course.ts";
import { getAdvancedStudyService } from "./advanced-study.ts";
import { getDatabase } from "./database.ts";
import { CourseStudyService } from "./formal-lesson-study.ts";
import { FormalStudySchedule } from "./formal-study-schedule.ts";
import { getN3StudyService } from "./n3-study.ts";
import { getN4StudyService } from "./n4-study.ts";
import { getN5StudyService } from "./n5-study.ts";

export function getFormalStudyServices() {
  const n5 = getN5StudyService();
  const n4 = getN4StudyService();
  const n3 = getN3StudyService();
  const n2 = getAdvancedStudyService("N2");
  const n1 = getAdvancedStudyService("N1");
  const active = [n5, n4, n3, n2, n1].filter((service) => service !== null);
  const database = getDatabase();
  const schedule = new FormalStudySchedule(database, (user) => active.flatMap((service) => service.reviewCandidates(user)),
    (level, reference) => level === "N4" ? n4?.audioVersion(reference) : undefined);
  for (const service of active) service.useSchedule(schedule);
  const review = new CourseStudyService(database, "review", undefined, { presentStep: presentAdvancedStudyCopy,
    eligible: (user) => active.some((service) => service.isEligible(user)) });
  review.useSchedule(schedule);
  return { n5, n4, n3, n2, n1, review };
}
