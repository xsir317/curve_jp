import { z } from "zod";
import { MasteryDimensionSchema } from "./content.ts";
import { NonBlankText } from "./fields.ts";

const N4AudioReference = z.string().regex(/^n4\.[a-z0-9.-]+$/u);
const N4ExampleSchema = z.strictObject({
  text: NonBlankText,
  reading: NonBlankText,
  meaning: NonBlankText,
  role: NonBlankText.optional(),
  audio: N4AudioReference.optional(),
});
const N4CardSchema = z.strictObject({
  id: NonBlankText,
  kind: z.enum(["vocabulary", "grammar", "contrast", "scene"]),
  title: NonBlankText,
  reading: NonBlankText.optional(),
  explanation: NonBlankText,
  pointIds: z.array(NonBlankText).optional(),
  audio: N4AudioReference.optional(),
  examples: z.array(N4ExampleSchema).min(1),
});
const N4QuestionSchema = z.strictObject({
  id: NonBlankText,
  cardId: NonBlankText,
  kind: z.enum(["choice", "text", "reading"]),
  prompt: NonBlankText,
  options: z.array(NonBlankText).optional(),
  accepted: z.array(NonBlankText).min(1),
  feedback: NonBlankText,
  item: NonBlankText,
  dimension: MasteryDimensionSchema,
  audio: N4AudioReference.optional(),
  audioClips: z.array(z.strictObject({ role: NonBlankText.optional(), audio: N4AudioReference })).optional(),
  evidence: z.literal("weak").optional(),
});
const N4LessonSchema = z.strictObject({
  id: NonBlankText, title: NonBlankText, cards: z.array(N4CardSchema).min(1), questions: z.array(N4QuestionSchema).min(1),
});
const N4ModuleSchema = z.strictObject({
  id: NonBlankText, title: NonBlankText, lessons: z.array(N4LessonSchema).min(1),
});
export const N4CourseSchema = z.strictObject({ version: NonBlankText, modules: z.array(N4ModuleSchema).min(1) });

export type N4Course = z.infer<typeof N4CourseSchema>;
export type N4Module = z.infer<typeof N4ModuleSchema>;
export type N4Lesson = z.infer<typeof N4LessonSchema>;
export type N4Card = z.infer<typeof N4CardSchema>;
export type N4Example = z.infer<typeof N4ExampleSchema>;
export type N4Question = z.infer<typeof N4QuestionSchema>;
