import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

export type ReviewedRecord = { kind: string; id: string; version: string; payload: unknown };
export type ReviewedContentBatch = { id: string; version: string; sources: string[]; records: ReviewedRecord[] };

export function reviewedContentDigest(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function reviewedTextRecord({ kind, id, source, reviewVersion, note, content }: {
  kind: string; id: string; source: string; reviewVersion: string; note: string; content: unknown;
}): ReviewedRecord {
  const payload = { review: { status: "approved", source, version: reviewVersion, note }, content };
  return { kind, id, version: reviewedContentDigest(payload), payload };
}

export function createReviewedContentBatch(id: string, sources: string[], records: ReviewedRecord[]): ReviewedContentBatch {
  return { id, version: reviewedContentDigest([sources, records.map(({ kind, id, version }) => [kind, id, version])]), sources, records };
}

const contentApplicationId = 0x43555243;

export function importReviewedContentBatch(database: DatabaseSync, batch: ReviewedContentBatch) {
  database.exec("BEGIN IMMEDIATE");
  try {
    const applicationId = database.prepare("PRAGMA application_id").get()?.application_id;
    const existingObjects = database.prepare("SELECT 1 FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' LIMIT 1").get();
    if (applicationId !== contentApplicationId && (applicationId !== 0 || existingObjects)) {
      throw new Error("目标不是 Curve 内容库；请选择单独的内容 SQLite 文件。");
    }
    if (applicationId === 0) database.exec(`PRAGMA application_id = ${contentApplicationId}`);
    database.exec(`
      CREATE TABLE IF NOT EXISTS reviewed_content_batches (
        id TEXT NOT NULL, version TEXT NOT NULL, sources TEXT NOT NULL, PRIMARY KEY (id, version)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS reviewed_content_records (
        batch_id TEXT NOT NULL, batch_version TEXT NOT NULL, kind TEXT NOT NULL,
        id TEXT NOT NULL, version TEXT NOT NULL, payload TEXT NOT NULL,
        PRIMARY KEY (batch_id, batch_version, kind, id),
        FOREIGN KEY (batch_id, batch_version) REFERENCES reviewed_content_batches(id, version)
      ) STRICT;
    `);
    const { changes } = database.prepare(`INSERT INTO reviewed_content_batches (id, version, sources)
      VALUES (?, ?, ?) ON CONFLICT (id, version) DO NOTHING`).run(batch.id, batch.version, JSON.stringify(batch.sources));
    if (changes > 0) {
      const add = database.prepare("INSERT INTO reviewed_content_records VALUES (?, ?, ?, ?, ?, ?)");
      for (const { kind, id, version, payload } of batch.records) {
        add.run(batch.id, batch.version, kind, id, version, JSON.stringify(payload));
      }
    }
    database.exec("COMMIT");
    return changes > 0 ? batch.records.length : 0;
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}
