import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";
import { loadContent } from "../src/content/load.ts";
import { createReviewedContentBatch, importReviewedContentBatch, reviewedContentDigest } from "../src/content/reviewed-content-db.ts";
import { readApprovedN5TextRows } from "./build-n5-content-review.mjs";

try {
  const { values } = parseArgs({ options: { database: { type: "string" } } });
  const destination = values.database;
  if (destination !== undefined && !destination.trim()) throw new Error("数据库路径不可为空。");
  if (destination) {
    const normalizedPath = (path: string) => process.platform === "win32" ? resolve(path).toLowerCase() : resolve(path);
    const learningDatabases = ["data/curve.sqlite", process.env.CURVE_DB_PATH].filter((path) => path !== undefined);
    if (learningDatabases.some((path) => normalizedPath(path) === normalizedPath(destination))) {
      throw new Error("目标对应学习数据库路径；请选择单独的内容 SQLite 文件。");
    }
  }

  loadContent();
  const rows = readApprovedN5TextRows();
  const sources = [...new Set(rows.map(({ source }) => source))];
  const records = rows.map(({ kind, id, source, reviewVersion, note, content }) => {
    const payload = { review: { status: "approved", source, version: reviewVersion, note }, content };
    return { kind, id, version: reviewedContentDigest(payload), payload };
  });
  const batch = createReviewedContentBatch("n5-full-reviewed-text", sources, records);
  const countByKind: Record<string, number> = {};
  for (const { kind } of records) countByKind[kind] = (countByKind[kind] ?? 0) + 1;

  let inserted: number | null = null;
  if (destination) {
    const database = new DatabaseSync(destination);
    try {
      inserted = importReviewedContentBatch(database, batch);
    } finally {
      database.close();
    }
  }
  console.log(JSON.stringify({ batch: batch.id, version: batch.version, records: countByKind, inserted }, null, 2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
