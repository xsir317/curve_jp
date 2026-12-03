import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { ContentCatalog } from "./load.ts";
import { NonBlankText } from "../domain/fields.ts";
import { createReviewedContentBatch, reviewedContentDigest, reviewedTextRecord } from "./reviewed-content-db.ts";

export const FixedListeningId = z.string().regex(/^s\.n5\.full\.m\.[0-9]{3}$/u);
const terms = z.array(NonBlankText);
const Mapping = z.strictObject({ id: FixedListeningId, words: terms, grammar: terms, pendingMappings: terms });
export const FixedListeningMappings = z.array(Mapping).min(1);

const wordFields = { id: NonBlankText, body: NonBlankText, accepted: terms.optional() };
const Grammar = z.strictObject({ id: NonBlankText, pattern: NonBlankText, meaning: NonBlankText, body: NonBlankText });
const Supplement = z.strictObject({
  words: z.array(z.strictObject({ ...wordFields, form: NonBlankText, reading: NonBlankText, sense: NonBlankText })),
  grammar: z.array(Grammar),
  wordUpdates: z.array(z.strictObject({ ...wordFields, alternateReadings: terms.optional() })),
  grammarUpdates: z.array(Grammar),
});
const MappingRecord = z.object({
  review: z.object({ status: z.literal("approved") }),
  content: z.strictObject({ baseTextVersion: NonBlankText, passageVersion: NonBlankText, mapping: Mapping }),
});
const batchId = "n5-fixed-listening-supplement";
const source = "docs/reviews/n5/fixed-listening-linking.md";
const mappingKind = "listening_prerequisite";
type Passages = ReadonlyMap<string, { version: string }>;

export function buildN5FixedListeningSupplement(catalog: ContentCatalog, baseTextVersion: string, passages: Passages,
  input: unknown, inputMappings: unknown) {
  const { words, grammar, wordUpdates, grammarUpdates } = Supplement.parse(input);
  const mappings = FixedListeningMappings.parse(inputMappings);
  const items = new Map(catalog.knowledgePoints.map((item) => [item.id, item]));
  const explanations = new Map(catalog.explanations.map((explanation) => [explanation.id, explanation]));
  const changed = new Set<string>();
  const records: ReturnType<typeof reviewedTextRecord>[] = [];

  function record(kind: string, id: string, content: unknown) {
    records.push(reviewedTextRecord({ kind, id, source, reviewVersion: reviewedContentDigest(content).slice(0, 16),
      note: "2026-12-03 增量复核通过及修订", content }));
  }

  function explanation(id: string, body: string) {
    if (changed.has(id)) throw new Error(`固定听读增补重复 ${id}`);
    changed.add(id);
    const previous = explanations.get(id);
    explanations.set(id, { id, body: previous ? previous.body + "\n\n" + body : body,
      examples: previous?.examples ?? [], contrasts: previous?.contrasts ?? [] });
  }

  for (const word of words) {
    const { id, form, reading, sense, body, accepted } = word;
    if (items.has(id)) throw new Error(`固定听读增补词条已存在 ${id}`);
    const explanation_id = `exp.${id}`;
    const alternate_readings = [...new Set((accepted ?? []).filter((value) =>
      value !== form && value !== reading && /^[\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u.test(value)))];
    items.set(id, { id, type: "word", form, reading, sense, levels: ["N5"], usage: [], corpus_freq: {},
      zh_relation: "无对应", relations: { prereq: [], confusable: [] }, explanation_id,
      ...(alternate_readings.length ? { alternate_readings } : {}) });
    explanation(explanation_id, body);
    record("vocabulary", id, word);
  }
  for (const update of wordUpdates) {
    const { id, body, alternateReadings } = update;
    const item = items.get(id);
    if (item?.type !== "word") throw new Error(`固定听读增补找不到词条 ${id}`);
    if (alternateReadings) {
      const readings = [...new Set([...(item.alternate_readings ?? []), ...alternateReadings])].filter((value) => value !== item.reading);
      items.set(id, { ...item, alternate_readings: readings });
    }
    explanation(item.explanation_id, body);
    record("vocabulary", id, update);
  }

  const grammarSkeleton = catalog.grammarSkeleton.slice();
  for (const entry of grammar) {
    const { id, pattern, meaning, body } = entry;
    if (items.has(id)) throw new Error(`固定听读增补语法已存在 ${id}`);
    const explanation_id = `exp.${id}`;
    items.set(id, { id, type: "grammar", pattern, meaning, levels: ["N5"], usage: [], corpus_freq: {},
      relations: { prereq: [], confusable: [] }, explanation_id });
    grammarSkeleton.push({ id, pattern, levels: ["N5"], sample_ids: [id] });
    explanation(explanation_id, body);
    record("grammar", id, entry);
  }
  for (const update of grammarUpdates) {
    const { id, pattern, meaning, body } = update;
    const item = items.get(id);
    if (item?.type !== "grammar") throw new Error(`固定听读增补找不到语法 ${id}`);
    items.set(id, { ...item, pattern, meaning });
    explanation(item.explanation_id, body);
    record("grammar", id, update);
  }

  const seen = new Set<string>();
  for (const mapping of mappings) {
    const { id, words, grammar, pendingMappings } = mapping;
    const passageVersion = passages.get(id)?.version;
    if (!passageVersion || pendingMappings.length || seen.has(id) || !words.length ||
        new Set([...words, ...grammar]).size !== words.length + grammar.length ||
        words.some((item) => items.get(item)?.type !== "word") ||
        grammar.some((item) => items.get(item)?.type !== "grammar")) {
      throw new Error(`固定听读已审增补先修关联无效 ${id}`);
    }
    seen.add(id);
    record(mappingKind, id, { baseTextVersion, passageVersion, mapping });
  }
  if (seen.size !== passages.size) throw new Error("固定听读增补缺少已审材料的先修关联");
  const vocabularySkeleton = new Map(catalog.vocabularySkeleton.map((entry) => [entry.form, entry]));
  for (const { id } of [...words, ...wordUpdates]) {
    const item = items.get(id);
    if (item?.type !== "word") continue;
    const entry = vocabularySkeleton.get(item.form);
    vocabularySkeleton.set(item.form, { form: item.form, levels: [...new Set([...(entry?.levels ?? []), ...item.levels])],
      readings: [...new Set([...(entry?.readings ?? []), item.reading, ...(item.alternate_readings ?? [])])] });
  }
  return {
    catalog: { ...catalog, knowledgePoints: [...items.values()], explanations: [...explanations.values()],
      vocabularySkeleton: [...vocabularySkeleton.values()], grammarSkeleton } satisfies ContentCatalog,
    batch: createReviewedContentBatch(batchId, [source, baseTextVersion], records),
  };
}

export function readN5FixedListeningMappings(database: DatabaseSync, baseTextVersion: string, passages: Passages) {
  if (!database.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'reviewed_content_batches'").get()) return undefined;
  const batch = database.prepare("SELECT version FROM reviewed_content_batches WHERE id = ?").all(batchId);
  if (!batch.length) return undefined;
  if (batch.length !== 1) throw new Error("固定听读增补批次重复");
  const rows = database.prepare(`
    SELECT id, version, payload FROM reviewed_content_records WHERE batch_id = ? AND batch_version = ? AND kind = ? ORDER BY id
  `).all(batchId, batch[0].version, mappingKind);
  const mappings = rows.map(({ id, version, payload }) => {
    const raw = JSON.parse(String(payload));
    const { content: { baseTextVersion: base, passageVersion, mapping } } = MappingRecord.parse(raw);
    if (mapping.id !== id || version !== reviewedContentDigest(raw) || base !== baseTextVersion ||
        passageVersion !== passages.get(mapping.id)?.version) {
      throw new Error(`固定听读增补与已审正文不匹配 ${id}`);
    }
    return mapping;
  });
  if (mappings.length !== passages.size) throw new Error("固定听读增补缺少先修关联");
  return FixedListeningMappings.parse(mappings);
}
