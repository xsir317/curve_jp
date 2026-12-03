import { z } from "zod";
import { KnowledgePointSchema } from "../domain/content.ts";
import { NonBlankText } from "../domain/fields.ts";
import type { ContentCatalog } from "./load.ts";
import { readMountedN5Audio, readMountedN5Text, type MountedN5Audio } from "./n5-mounted-content.ts";
import { findReviewedN5ExampleAudio, mergeReviewedN5Example } from "./n5-reviewed-examples.ts";

const ReviewedVocabulary = z.object({
  review: z.object({ status: z.literal("approved") }),
  content: z.object({
    id: NonBlankText, form: NonBlankText, reading: NonBlankText, meaning: NonBlankText, usage: NonBlankText,
    pos: NonBlankText, notes: NonBlankText.optional(), answers: z.array(NonBlankText).min(1),
    variants: z.array(z.object({ reading: NonBlankText })).default([]),
    examples: z.array(z.object({ id: NonBlankText, text: NonBlankText, reading: NonBlankText, zh: NonBlankText })).min(1),
  }),
});

function kanaMatchKey(reading: string) {
  return reading.normalize("NFKC").replace(/[ァ-ヶ]/gu, (letter) => String.fromCharCode(letter.charCodeAt(0) - 96));
}

function recordingKey(form: string, reading: string) {
  return JSON.stringify([form, reading]);
}

export function bindMountedN5Vocabulary(catalog: ContentCatalog, directory: string): ContentCatalog {
  const rows = readMountedN5Text(directory, "vocabulary");
  const recordings = readMountedN5Audio(directory);
  const knowledge = new Map(catalog.knowledgePoints.map((item) => [item.id, item]));
  const explanations = new Map(catalog.explanations.map((item) => [item.id, item]));
  const materials = new Map(catalog.materials.map((item) => [item.id, item]));
  const vocabularyAudio = new Map(catalog.vocabularyAudio.map((entry) => [recordingKey(entry.form, entry.reading), entry]));

  const knownRecordings = new Map<string, Set<string>>();
  for (const { form, reading, audio } of catalog.vocabularyAudio) {
    const key = recordingKey(form, kanaMatchKey(reading));
    const sameReading = knownRecordings.get(key) ?? new Set<string>();
    sameReading.add(audio);
    knownRecordings.set(key, sameReading);
  }
  const reviewedRecordings = new Map<string, MountedN5Audio[]>();
  for (const recording of recordings.values()) {
    for (const { kind, id, version } of recording.targets) {
      if (kind !== "vocabulary" || rows.get(id)?.version !== version) continue;
      const entries = reviewedRecordings.get(id) ?? [];
      entries.push(recording);
      reviewedRecordings.set(id, entries);
    }
  }

  for (const [id, { payload, version }] of rows) {
    const { content } = ReviewedVocabulary.parse(payload);
    const { form, reading, meaning, usage, pos, notes, variants, examples } = content;
    const known = knowledge.get(id);
    if (content.id !== id || known && (known.type !== "word" || known.form !== form || known.reading !== reading)) {
      throw new Error(`复核词汇与稳定词形或假名编号不符 ${id}`);
    }

    const explanationId = known?.explanation_id ?? `exp.${id}`;
    const alternateReadings = [...new Set([...(known?.alternate_readings ?? []), ...variants.map((variant) => variant.reading)])]
      .filter((variant) => variant !== reading);
    knowledge.set(id, KnowledgePointSchema.parse({
      ...(known ?? { id, type: "word", form, reading, sense: meaning, levels: ["N5"], corpus_freq: {},
        relations: { prereq: [], confusable: [] }, zh_relation: "无对应" }),
      explanation_id: explanationId, usage: [...new Set([...(known?.usage ?? []), pos])],
      ...(alternateReadings.length ? { alternate_readings: alternateReadings } : {}),
    }));

    const target = { kind: "vocabulary", id, version };
    for (const example of examples) {
      mergeReviewedN5Example(materials, example, id, findReviewedN5ExampleAudio(recordings, target, example));
    }
    const previous = explanations.get(explanationId);
    const body = [...new Set([previous?.body, usage, notes].filter((line) => line !== undefined))].join("\n");
    explanations.set(explanationId, { id: explanationId, body, contrasts: previous?.contrasts ?? [],
      examples: [...new Set([...(previous?.examples ?? []), ...examples.map((example) => example.id)])] });

    const key = recordingKey(form, reading);
    const exact = vocabularyAudio.get(key);
    const spoken = kanaMatchKey(reading);
    const mounted = new Set((reviewedRecordings.get(id) ?? []).flatMap(({ asset, audio }) =>
      asset.text === form && kanaMatchKey(asset.reading.replace(/。$/u, "")) === spoken ? [audio] : []));
    const legacy = knownRecordings.get(recordingKey(form, spoken));
    if (!exact && (mounted.size > 1 || !mounted.size && (legacy?.size ?? 0) > 1)) {
      throw new Error(`复核词汇存在多个同词形和读音的独立录音 ${id}`);
    }
    const audio = exact?.audio ?? [...mounted][0] ?? (legacy && [...legacy][0]);
    if (audio) vocabularyAudio.set(key, { form, reading, items: [...new Set([...(exact?.items ?? []), id])], audio });
  }
  return { ...catalog, knowledgePoints: [...knowledge.values()], explanations: [...explanations.values()],
    materials: [...materials.values()], vocabularyAudio: [...vocabularyAudio.values()] };
}
