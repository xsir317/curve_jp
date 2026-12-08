import { z } from "zod";
import { FormalStudyLevelSchema, type FormalStudyLevel } from "./formal-study.ts";

export const LearningStartingLevelSchema = z.enum(["beginner", ...FormalStudyLevelSchema.options]);
export type LearningStartingLevel = z.infer<typeof LearningStartingLevelSchema>;

export function startsAtOrAbove(start: LearningStartingLevel | undefined, level: FormalStudyLevel) {
  return start !== undefined && start !== "beginner" && Number(start[1]) <= Number(level[1]);
}

export function isSupplementalLevel(start: LearningStartingLevel | undefined, level: FormalStudyLevel) {
  return start !== level && startsAtOrAbove(start, level);
}
