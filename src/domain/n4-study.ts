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

export const CourseImportanceSchema = z.enum(["high", "normal", "low"]);
const N3ExampleSchema = N4ExampleSchema.omit({ audio: true });
const N3CardSchema = N4CardSchema.omit({ audio: true }).extend({
  kind: z.enum([...N4CardSchema.shape.kind.options, "kanji"]),
  examples: z.array(N3ExampleSchema),
  importance: CourseImportanceSchema.optional(),
  zhTrap: NonBlankText.optional(),
}).refine(({ kind, examples }) => kind === "vocabulary" || examples.length > 0, {
  path: ["examples"], message: "汉字读音卡须有例词，语法、辨析和场景须有文字例句",
});
const N3QuestionSchema = N4QuestionSchema.omit({ audio: true, audioClips: true }).extend({
  distractors: z.array(NonBlankText).min(4).max(9).optional(),
}).refine(({ dimension }) => dimension !== "听辨", { path: ["dimension"], message: "N3 文字课不提供听辨题" })
  .refine(({ kind, accepted, distractors, options }) => !distractors || (kind === "choice" && accepted.length === 1 &&
    new Set(distractors).size === distractors.length && !distractors.includes(accepted[0]) && options?.length === 4 &&
    new Set(options).size === options.length && options.includes(accepted[0]) &&
    options.every((option) => option === accepted[0] || distractors.includes(option))),
  { path: ["distractors"], message: "动态辨义选项须有一个正解和互不重复的干扰项" });
const N3LessonSchema = N4LessonSchema.extend({
  cards: z.array(N3CardSchema).min(1), questions: z.array(N3QuestionSchema).min(1),
});
const N3ModuleSchema = N4ModuleSchema.extend({ lessons: z.array(N3LessonSchema).min(1) });
export const N3CourseSchema = N4CourseSchema.extend({ modules: z.array(N3ModuleSchema).min(1) });

export type N4Course = z.infer<typeof N4CourseSchema>;
export type N4Module = z.infer<typeof N4ModuleSchema>;
export type N4Lesson = z.infer<typeof N4LessonSchema>;
export type N4Card = z.infer<typeof N4CardSchema>;
export type N4Example = z.infer<typeof N4ExampleSchema>;
export type N4Question = z.infer<typeof N4QuestionSchema>;
export type N3Course = z.infer<typeof N3CourseSchema>;
export type N3Lesson = z.infer<typeof N3LessonSchema>;
export type N3Card = z.infer<typeof N3CardSchema>;
export type N3Question = z.infer<typeof N3QuestionSchema>;
export type CourseCard = Omit<N4Card, "kind"> & Pick<N3Card, "kind" | "importance" | "zhTrap">;
