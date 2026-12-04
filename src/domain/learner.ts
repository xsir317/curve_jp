import { z } from "zod";
import { MasteryDimensionSchema } from "./content.ts";
import { NonBlankText } from "./fields.ts";

const EventFields = {
  user: NonBlankText,
  ts: z.iso.datetime({ offset: true }),
};

const EvidenceEvent = z.strictObject({
  ...EventFields,
  item: NonBlankText,
  dim: MasteryDimensionSchema,
  outcome: z.enum(["pass", "fail", "hint"]),
  evidence: z.enum(["strong", "weak"]),
  modality: z.enum(["typed", "spoken"]),
  context: NonBlankText.optional(),
  response_ms: z.number().int().nonnegative().optional(),
  spot_check_for: NonBlankText.optional(),
});

const MasteryDeclaration = z.strictObject({
  ...EventFields,
  kind: z.literal("declare_mastered"),
  item: NonBlankText,
  declaration_id: z.uuid().optional(),
  owner: z.literal("formal").optional(),
});

const ConceptEvent = z.strictObject({
  ...EventFields,
  kind: z.enum(["concept_read", "concept_reshown"]),
  concept: NonBlankText,
});

export const EventSchema = z.union([EvidenceEvent, MasteryDeclaration, ConceptEvent]);

export const MasterySchema = z.strictObject({
  user: NonBlankText,
  item: NonBlankText,
  dim: MasteryDimensionSchema,
  stability: z.number().nonnegative(),
  difficulty: z.number().nonnegative(),
  due: z.iso.datetime({ offset: true }),
});

export const ConceptStateSchema = z.strictObject({
  user: NonBlankText,
  concept: NonBlankText,
  status: z.enum(["unread", "read"]),
});

const Goals = z.array(z.enum(["jlpt", "gaokao", "career", "life", "hobby"])).refine(
  (goals) => new Set(goals).size === goals.length,
  "学习目的不可重复",
);

export const LearnerProfileSchema = z.strictObject({
  user: NonBlankText,
  goals: Goals,
  domains: z.array(NonBlankText),
});

export type LearnerEvent = z.infer<typeof EventSchema>;
export type Mastery = z.infer<typeof MasterySchema>;
export type ConceptState = z.infer<typeof ConceptStateSchema>;
export type LearnerProfile = z.infer<typeof LearnerProfileSchema>;
