import { z } from "zod";

export const LearningStartingLevelSchema = z.enum(["beginner", "N5", "N4"]);
export type LearningStartingLevel = z.infer<typeof LearningStartingLevelSchema>;
