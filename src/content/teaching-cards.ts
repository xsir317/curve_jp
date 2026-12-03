import { z } from "zod";
import {
  ExplanationSchema, JlptLevel, KnowledgePointSchema, MASTERY_DIMENSIONS_BY_TYPE, MasteryDimensionSchema, MaterialSchema,
} from "../domain/content.ts";
import { NonBlankText } from "../domain/fields.ts";
import type { ContentCatalog } from "./load.ts";

const References = z.array(NonBlankText).refine((values) => new Set(values).size === values.length, "引用不能重复");
const Readings = z.array(z.string().regex(/^[\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u)).min(1)
  .refine((values) => new Set(values).size === values.length, "显示读法不能重复");
const ExerciseSchema = z.strictObject({
  id: NonBlankText,
  prompt: NonBlankText,
  accepted: z.array(NonBlankText).min(1),
  options: z.array(NonBlankText).min(2).optional(),
  feedback: NonBlankText.optional(),
}).refine(({ options, accepted }) => new Set(accepted).size === accepted.length &&
  (!options || (new Set(options).size === options.length && accepted.every((answer) => options.includes(answer)))),
"练习答案和选项不能重复，选择题答案须出现在选项内");

export const TeachingCardSchema = z.strictObject({
  id: NonBlankText,
  level: JlptLevel,
  pointId: NonBlankText,
  mode: z.enum(["introduce", "extend", "review"]),
  explanationId: NonBlankText,
  exampleIds: References,
  displayReadings: Readings.optional(),
  practice: z.array(z.strictObject({
    dimension: MasteryDimensionSchema,
    exerciseIds: References.refine((values) => values.length > 0, "考查要求须有练习"),
    requirementId: NonBlankText.optional(),
  })),
}).superRefine(({ pointId, practice }, context) => {
  const prefix = `req.${pointId}.`;
  practice.forEach(({ requirementId }, index) => {
    if (requirementId !== undefined &&
      (!requirementId.startsWith(prefix) || !/^[a-z][a-z0-9-]*$/u.test(requirementId.slice(prefix.length)))) {
      context.addIssue({
        code: "custom",
        path: ["practice", index, "requirementId"],
        message: `考查要求编号须为 ${prefix}<能力>，能力以小写字母开头，使用小写字母、数字及连字符`,
      });
    }
  });
});

export const TeachingCardBatchSchema = z.strictObject({
  schemaVersion: z.literal(1),
  points: z.array(KnowledgePointSchema),
  explanations: z.array(ExplanationSchema),
  materials: z.array(MaterialSchema),
  exercises: z.array(ExerciseSchema),
  cards: z.array(TeachingCardSchema).min(1),
});

export type TeachingCard = z.output<typeof TeachingCardSchema>;
export type TeachingCardBatch = z.output<typeof TeachingCardBatchSchema>;
type Baseline = Pick<ContentCatalog, "knowledgePoints" | "materials" | "explanations">;
type Requirement = {
  pointId: string;
  dimension: z.output<typeof MasteryDimensionSchema>;
  firstLevel: number;
};

function indexById<T extends { id: string }>(values: readonly T[], label: string) {
  const result = new Map<string, T>();
  for (const value of values) {
    if (result.has(value.id)) throw new Error(`重复的${label} ${value.id}`);
    result.set(value.id, value);
  }
  return result;
}

function requireReference<T>(index: ReadonlyMap<string, T>, id: string, label: string, owner: string): T {
  const value = index.get(id);
  if (!value) throw new Error(`${owner} 找不到${label} ${id}`);
  return value;
}

export function validateTeachingCards(input: unknown, baseline?: Baseline): TeachingCardBatch {
  const batch = TeachingCardBatchSchema.parse(input);
  const points = indexById([...(baseline?.knowledgePoints ?? []), ...batch.points], "知识点");
  const explanations = indexById([...(baseline?.explanations ?? []), ...batch.explanations], "讲解");
  const materials = indexById([...(baseline?.materials ?? []), ...batch.materials], "语料");
  const exercises = indexById(batch.exercises, "练习");
  indexById(batch.cards, "教学卡编号");

  for (const { id, explanation_id: explanationId, relations } of batch.points) {
    if (explanationId) requireReference(explanations, explanationId, "讲解", id);
    for (const pointId of [...relations.prereq, ...(relations.composed_of ?? []), ...relations.confusable]) {
      requireReference(points, pointId, "知识点", id);
    }
  }
  for (const { id, items } of batch.materials) {
    for (const pointId of items) requireReference(points, pointId, "知识点", id);
  }
  for (const { id, examples, contrasts } of batch.explanations) {
    for (const example of examples) requireReference(materials, example, "语料", id);
    for (const contrast of contrasts) requireReference(points, contrast.item, "知识点", id);
  }

  const assigned = new Set<string>();
  const introductions = new Set<string>();
  const n5Points = new Set((baseline?.knowledgePoints ?? [])
    .filter(({ levels }) => levels.includes("N5")).map(({ id }) => id));
  const requirements = new Map<string, Requirement>();
  for (const { id, level, pointId, mode, explanationId, exampleIds, practice } of batch.cards) {
    const assignment = JSON.stringify([pointId, level]);
    if (assigned.has(assignment)) throw new Error(`重复的同级教学卡 ${pointId} ${level}`);
    assigned.add(assignment);

    const point = requireReference(points, pointId, "知识点", id);
    if (mode === "introduce") {
      if (introductions.has(pointId)) throw new Error(`知识点 ${pointId} 重复安排首次引入`);
      if (level !== "N5" && n5Points.has(pointId)) {
        throw new Error(`知识点 ${pointId} 已在 N5 引入，请选择扩展或复习`);
      }
      introductions.add(pointId);
    }
    const explanation = requireReference(explanations, explanationId, "讲解", id);
    for (const exampleId of exampleIds) {
      const example = requireReference(materials, exampleId, "语料", id);
      if (!example.items.includes(pointId)) throw new Error(`${id} 的语料 ${exampleId} 未关联知识点 ${pointId}`);
    }
    for (const exampleId of explanation.examples) {
      if (!exampleIds.includes(exampleId)) throw new Error(`${id} 的讲解例句 ${exampleId} 未列入本卡例句`);
    }

    const shared = new Set<string>();
    const independent = new Set<string>();
    for (const { dimension, exerciseIds, requirementId } of practice) {
      if (!MASTERY_DIMENSIONS_BY_TYPE[point.type].some((value) => value === dimension)) {
        throw new Error(`${id} 的知识点不支持考查维度 ${dimension}`);
      }
      for (const exerciseId of exerciseIds) requireReference(exercises, exerciseId, "练习", id);
      if (requirementId === undefined) {
        if (shared.has(dimension)) throw new Error(`${id} 存在重复的共享维度 ${dimension}`);
        shared.add(dimension);
        continue;
      }

      const previous = requirements.get(requirementId);
      if (previous && (previous.pointId !== pointId || previous.dimension !== dimension)) {
        throw new Error(`考查要求 ${requirementId} 绑定的知识点或维度不一致`);
      }
      if (independent.has(requirementId)) throw new Error(`${id} 存在重复的考查要求 ${requirementId}`);
      independent.add(requirementId);
      const introduced = mode === "review" ? Infinity : JlptLevel.options.indexOf(level);
      requirements.set(requirementId, { pointId, dimension, firstLevel: Math.min(previous?.firstLevel ?? Infinity, introduced) });
    }
  }

  for (const { id, level, mode, practice } of batch.cards) {
    if (mode !== "review") continue;
    for (const { requirementId } of practice) {
      if (requirementId && requirements.get(requirementId)!.firstLevel >= JlptLevel.options.indexOf(level)) {
        throw new Error(`复习卡 ${id} 只能沿用较初级教学卡已引入的考查要求 ${requirementId}`);
      }
    }
  }
  return batch;
}
