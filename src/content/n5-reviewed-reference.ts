import { z } from "zod";
import { NonBlankText } from "../domain/fields.ts";
import type { Material } from "../domain/content.ts";
import type { ContentCatalog } from "./load.ts";
import { readMountedN5Audio, readMountedN5Text } from "./n5-mounted-content.ts";
import { reviewedContentDigest } from "./reviewed-content-db.ts";

const digest = z.string().regex(/^[a-f0-9]{64}$/u);
const references = z.array(NonBlankText);
const review = z.strictObject({
  status: z.literal("approved"),
  source: NonBlankText,
  version: z.string().regex(/^[a-f0-9]{16}$/u),
  note: z.string(),
});
const exampleFields = { id: NonBlankText, text: NonBlankText, reading: NonBlankText, zh: NonBlankText, spoken: NonBlankText.optional() };
const example = z.strictObject(exampleFields);
const exerciseFields = { prompt: NonBlankText, accepted: references.min(1) };
const exercise = z.strictObject({ ...exerciseFields, options: references.min(2).optional() });
const recording = z.strictObject({
  asset: z.strictObject({ id: NonBlankText, number: NonBlankText, text: NonBlankText, reading: NonBlankText }),
  audio: z.string().regex(/^audio\/n5review\/[a-f0-9]{64}\.mp3$/u),
  audioSha256: digest,
});
const trigger = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("after_examples"), stage: NonBlankText, min: z.number().int().positive() }),
  z.strictObject({ type: z.enum(["first_encounter", "existing", "lookup"]), stage: NonBlankText }),
]);
const concept = z.strictObject({
  id: NonBlankText, title: NonBlankText, kind: z.enum(["system", "pattern", "pragmatic", "trivia"]), body: NonBlankText,
  covers: references.min(1), trigger, examples: z.array(z.union([example, z.strictObject({ ref: NonBlankText })])),
  checks: z.array(exercise).max(2), sources: references,
});
const fixedMaterial = z.strictObject({
  ...exampleFields, title: NonBlankText, kind: z.enum(["passage", "dialogue"]), focus: references,
  checks: z.array(exercise).min(1), production: exercise,
});
const starter = z.strictObject({
  id: NonBlankText, title: NonBlankText, track: z.enum(["starter", "starter-extension"]),
  targets: z.array(z.strictObject({ form: NonBlankText, reading: NonBlankText, wordId: NonBlankText.optional(),
    supplement: z.boolean().optional(), contrastOnly: z.boolean().optional() })).min(1),
  grammar: references, notes: references.optional(), dictation: NonBlankText,
  dialogue: z.array(z.strictObject({ ...exampleFields, ref: NonBlankText.optional(), speaker: NonBlankText })).min(2).max(3),
  practice: z.strictObject({ ...exampleFields, ...exerciseFields, ref: NonBlankText.optional() }),
});

function reviewedSection<T extends z.ZodType>(schema: T) {
  return z.array(z.strictObject({ id: NonBlankText, version: digest, review,
    content: schema, recordings: z.array(recording) }));
}

export const ReviewedN5ReferenceSchema = z.strictObject({
  concepts: reviewedSection(concept),
  materials: reviewedSection(fixedMaterial),
  quantities: reviewedSection(example),
  starter: reviewedSection(starter),
});

export type ReviewedN5Reference = z.infer<typeof ReviewedN5ReferenceSchema>;

// Link only the knowledge points actually illustrated by each reviewed number or time sentence.
const quantityItems: Readonly<Record<string, readonly string[]>> = {
  "s.n5.qd.001": ["w.水.1", "g.n5.o-kudasai"],
  "s.n5.qd.002": ["w.卵.1", "g.も.追加"],
  "s.n5.qd.003": ["w.卵.1", "w.いくつ.1", "g.は.主題", "g.か.疑問"],
  "s.n5.qd.004": ["w.二つ.1", "g.n5.o-kudasai"],
  "s.n5.qd.005": ["w.卵.1", "w.一つ.1", "w.買う.1", "g.を.対象"],
  "s.n5.qd.006": ["w.友達.1", "w.一人.1", "w.来る.1", "g.が.主語"],
  "s.n5.qd.007": ["w.学生.1", "w.二人.1", "w.来る.1", "g.が.主語"],
  "s.n5.qd.008": ["w.水.1", "w.買う.1", "g.を.対象"],
  "s.n5.qd.009": ["w.水.1", "w.買う.1", "g.を.対象"],
  "s.n5.qd.010": ["w.紙.1", "g.n5.o-kudasai"],
  "s.n5.qd.011": ["w.今日.1", "w.図書館.1", "w.行く.1", "g.に.目的地", "g.か.疑問"],
  "s.n5.qd.012": ["w.四月.1", "w.一日.2", "w.行く.1", "g.に.時間"],
  "s.n5.qd.013": ["w.何時.1", "w.会う.1", "g.に.時間", "g.か.疑問"],
  "s.n5.qd.014": ["w.半.1", "w.会う.1", "g.に.時間"],
  "s.n5.qd.015": ["w.二十日.1", "w.友達.1", "w.来る.1", "g.に.時間", "g.が.主語"],
  "s.n5.qd.016": ["w.今日.1", "w.一日.1", "w.家.1", "w.本.1", "w.読む.1", "g.で.場所", "g.を.対象"],
  "s.n5.qd.017": ["w.今朝.1", "w.七時.1", "w.起きる.1", "g.に.時間", "g.n5.mashita"],
  "s.n5.qd.018": ["w.九時.1", "w.電車.1", "w.来る.1", "g.に.時間", "g.が.主語"],
};

export function bindReviewedN5Reference(catalog: ContentCatalog, directory: string): ContentCatalog & { n5Reference: ReviewedN5Reference } {
  const byTarget = new Map<string, z.infer<typeof recording>[]>();
  const key = (kind: string, id: string, version: string) => JSON.stringify([kind, id, version]);
  for (const { targets, asset, audio, audioSha256 } of readMountedN5Audio(directory).values()) {
    for (const { kind, id, version } of targets) {
      const identity = key(kind, id, version);
      const attached = byTarget.get(identity) ?? [];
      attached.push({ asset, audio, audioSha256 });
      byTarget.set(identity, attached);
    }
  }

  const envelope = z.strictObject({ review, content: z.looseObject({ id: NonBlankText }) });
  function read(kind: "concept" | "material" | "quantity" | "starter") {
    return [...readMountedN5Text(directory, kind)].map(([id, { version, payload }]) => {
      const parsed = envelope.parse(payload);
      if (parsed.content.id !== id || reviewedContentDigest(payload) !== version) {
        throw new Error(`N5 已审正文的标识或指纹不符 ${kind} ${id}`);
      }
      return { id, version, ...parsed, recordings: byTarget.get(key(kind, id, version)) ?? [] };
    });
  }

  const n5Reference = ReviewedN5ReferenceSchema.parse({
    concepts: read("concept"), materials: read("material"), quantities: read("quantity"), starter: read("starter"),
  });
  const items = new Set(catalog.knowledgePoints.map(({ id }) => id));
  const materials = new Map(catalog.materials.map((material) => [material.id, material]));
  for (const { content, recordings } of n5Reference.quantities) {
    const { id, text, reading, zh } = content;
    const links = quantityItems[id];
    if (!links || links.some((item) => !items.has(item))) throw new Error(`N5 数量例句的知识点缺失 ${id}`);
    const clip = recordings.find(({ asset }) => asset.id === id);
    if (clip && (clip.asset.text !== text || clip.asset.reading !== reading)) throw new Error(`N5 数量例句的录音不符 ${id}`);
    const prior = materials.get(id);
    if (prior && (prior.text !== text || prior.reading !== reading || prior.zh !== zh)) {
      throw new Error(`N5 数量例句与已有语料不符 ${id}`);
    }
    const material: Material = { id, kind: "sentence", text, reading, zh, items: [...links], domain: "数量、日期与时间",
      source: "curated", review: { status: "approved", reviewers: ["N5 全量复核"] }, ...(clip && { audio: clip.audio }) };
    materials.set(id, { ...material, ...prior, items: [...new Set([...material.items, ...(prior?.items ?? [])])] });
  }
  // Full listening recordings are served only by the learner-gated fixed-listening service.
  return { ...catalog, materials: [...materials.values()], n5Reference };
}
