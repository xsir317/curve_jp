import { z } from "zod";
import { ExplanationSchema, KnowledgePointSchema } from "../domain/content.ts";
import { NonBlankText } from "../domain/fields.ts";
import type { ContentCatalog } from "./load.ts";
import { readMountedN5Text } from "./n5-mounted-content.ts";

export const classroomListening = "s.n5.full.m.009";
export const listeningPreparationQuestions = {
  "w.教室.1": {
    prompt: "「きょうしつ」指什么地方？",
    options: ["体育馆", "教室", "办公室"],
    answerIndex: 1,
  },
  "w.あの.1": {
    prompt: "「あの」放在哪里，表示什么？",
    options: ["放在句末，表示疑问", "放在动词前，表示正在做", "放在名词前，指较远或双方都知道的人或物"],
    answerIndex: 2,
  },
  "w.黒い.1": {
    prompt: "「くろい」表示什么颜色？",
    options: ["黑色", "红色", "白色"],
    answerIndex: 0,
  },
} as const;

const ReviewedWord = z.object({
  review: z.object({ status: z.literal("approved") }),
  content: z.object({
    id: NonBlankText, form: NonBlankText, reading: NonBlankText, meaning: NonBlankText, usage: NonBlankText,
    pos: NonBlankText.optional(),
    examples: z.array(z.object({ text: NonBlankText, reading: NonBlankText, zh: NonBlankText })).min(1),
  }),
});

export function bindMountedListeningPreparation(catalog: ContentCatalog, directory: string): ContentCatalog {
  const reviewed = readMountedN5Text(directory, "vocabulary");
  const existing = new Map(catalog.knowledgePoints.map((word) => [word.id, word]));
  const knowledgePoints = [...catalog.knowledgePoints];
  const explanations = [...catalog.explanations];
  for (const id of Object.keys(listeningPreparationQuestions)) {
    const { content } = ReviewedWord.parse(reviewed.get(id)?.payload);
    const { form, reading, meaning, usage, pos, examples: [example] } = content;
    const known = existing.get(id);
    if (content.id !== id || known && (known.type !== "word" || known.form !== form || known.reading !== reading)) {
      throw new Error("听前预习词条与已审词形或读音不一致 " + id);
    }
    if (known) continue;
    const explanationId = `exp.${id}`;
    knowledgePoints.push(KnowledgePointSchema.parse({ id, type: "word", form, reading, sense: meaning, usage: pos ? [pos] : [],
      levels: ["N5"], corpus_freq: {}, relations: { prereq: [], confusable: [] }, zh_relation: form === meaning ? "同形同义" : "无对应",
      explanation_id: explanationId }));
    const note = id === "w.あの.1" ? "后面接名词。" : "";
    explanations.push(ExplanationSchema.parse({ id: explanationId,
      body: `${note}${usage}\n${example.text}\n${example.reading}\n${example.zh}`, examples: [], contrasts: [] }));
  }
  return { ...catalog, knowledgePoints, explanations };
}
