import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { ContentCatalog } from "./load.ts";

const collections = [
  "knowledgePoints", "materials", "starterLessons", "starterConcepts", "starterTextReadings",
  "explanations", "vocabularyAudio", "vocabularySkeleton", "grammarSkeleton",
  "kanaDiscrimination", "kanaParticleNotes", "kanaConcepts", "n5Reference",
] as const satisfies readonly (keyof ContentCatalog)[];
type Collection = typeof collections[number];
type Version = { text: string; audio: string };
type CatalogEntry = NonNullable<ContentCatalog[Collection]> extends infer Data ?
  Data extends readonly (infer Entry)[] ? Entry : Data : never;
const countSchema = z.record(z.enum(collections), z.number().int().nonnegative());
const schemaVersion = 1;

function identify(collection: Collection, value: CatalogEntry) {
  if (collection === "n5Reference") return "reference";
  if ("id" in value) return value.id;
  if ("concept" in value) return value.concept.id;
  if ("kanaId" in value) return value.kanaId;
  if ("form" in value && "reading" in value) return JSON.stringify([value.form, value.reading]);
  if ("form" in value) return value.form;
  throw new Error(`教学目录记录缺少标识 ${collection}`);
}

export function writeN5TeachingSnapshot(database: DatabaseSync, source: Version, catalog: ContentCatalog) {
  database.exec("BEGIN IMMEDIATE");
  try {
    database.exec(`
      CREATE TABLE n5_teaching_catalog_metadata (
        format INTEGER NOT NULL PRIMARY KEY,
        text_version TEXT NOT NULL,
        audio_version TEXT NOT NULL,
        counts TEXT NOT NULL CHECK (json_valid(counts))
      ) STRICT;
      CREATE TABLE n5_teaching_catalog (
        collection TEXT NOT NULL,
        id TEXT NOT NULL,
        position INTEGER NOT NULL,
        payload TEXT NOT NULL CHECK (json_valid(payload)),
        PRIMARY KEY (collection, id),
        UNIQUE (collection, position)
      ) STRICT;
    `);
    const insert = database.prepare("INSERT INTO n5_teaching_catalog VALUES (?, ?, ?, ?)");
    const counts: Partial<Record<Collection, number>> = {};
    for (const collection of collections) {
      const entries = collection === "n5Reference" ? (catalog.n5Reference ? [catalog.n5Reference] : []) : catalog[collection];
      counts[collection] = entries.length;
      for (const [index, item] of entries.entries()) {
        insert.run(collection, identify(collection, item), index, JSON.stringify(item));
      }
    }
    const validatedCounts = countSchema.parse(counts);
    database.prepare("INSERT INTO n5_teaching_catalog_metadata VALUES (?, ?, ?, ?)")
      .run(schemaVersion, source.text, source.audio, JSON.stringify(validatedCounts));
    database.exec("COMMIT");
    return validatedCounts;
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}

export function readN5TeachingSnapshot(database: DatabaseSync, source: Version): Record<string, unknown> | null {
  const table = database.prepare("SELECT name FROM sqlite_schema WHERE name = 'n5_teaching_catalog_metadata'").get();
  if (!table) return null;
  const version = database.prepare("SELECT * FROM n5_teaching_catalog_metadata").all();
  const metadata = version[0];
  if (version.length !== 1 || metadata.format !== schemaVersion) throw new Error("正式 N5 教学目录格式不支持");
  if (metadata.text_version !== source.text || metadata.audio_version !== source.audio) throw new Error("正式 N5 教学目录与复核批次不匹配");
  const counts = countSchema.parse(JSON.parse(String(metadata.counts)));
  const total = database.prepare("SELECT count(*) AS total FROM n5_teaching_catalog").get()?.total;
  if (total !== Object.values(counts).reduce((sum, count) => sum + count, 0)) throw new Error("正式 N5 教学目录记录不完整");
  const select = database.prepare("SELECT position, payload FROM n5_teaching_catalog WHERE collection = ? ORDER BY position");
  const snapshot: Record<string, unknown> = {};
  for (const collection of collections) {
    const rows = select.all(collection);
    if (rows.length !== counts[collection] || rows.some(({ position }, index) => position !== index) ||
        (collection === "n5Reference" && rows.length > 1)) throw new Error(`正式 N5 教学目录记录不完整 ${collection}`);
    if (collection === "n5Reference" && !rows.length) continue;
    const entries = rows.map(({ payload }) => JSON.parse(String(payload)) as unknown);
    snapshot[collection] = collection === "n5Reference" ? entries[0] : entries;
  }
  return snapshot;
}
