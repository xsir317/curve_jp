import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";
import { loadContent } from "./load.ts";
import { createN5Segmenter } from "./n5-segmentation.ts";
import { importStarterBatch, validateStarterBatch } from "./reviewed-starter-import.ts";

try {
  const { values } = parseArgs({ options: { review: { type: "string" }, database: { type: "string" } } });
  if (values.review === "" || values.database === "") throw new Error("审核文件和数据库路径不可为空。");
  const reviewPath = values.review ?? "docs/reviews/n5/starter-import-approved.json";
  const review = JSON.parse(readFileSync(reviewPath, "utf8").replace(/^\uFEFF/u, ""));
  const catalog = loadContent();
  const files = new Set<string>();
  const batch = validateStarterBatch(catalog, review, (path) => {
    const file = resolve("content", path);
    files.add(file);
    return readFileSync(file);
  }, await createN5Segmenter(catalog));
  for (const file of files) {
    const result = spawnSync("lame", ["--silent", "--decode", file, "-"], { maxBuffer: 16 * 1024 * 1024 });
    if (result.error) throw new Error(`无法运行 LAME。请使用 Docker Compose 的 audio-tools 服务。${result.error.message}`);
    if (result.status !== 0 || result.stdout.toString("ascii", 0, 4) !== "RIFF" || result.stdout.length <= 44) {
      throw new Error(`无法解码带有效声音帧的 MP3 ${file}`);
    }
  }

  const countByKind: Record<string, number> = {};
  for (const { kind } of batch.records) countByKind[kind] = (countByKind[kind] ?? 0) + 1;
  let inserted: number | null = null;
  if (values.database) {
    const database = new DatabaseSync(values.database);
    try {
      inserted = importStarterBatch(database, batch);
    } finally {
      database.close();
    }
  }
  console.log(JSON.stringify({ batch: batch.id, version: batch.version, records: countByKind, decoded: files.size, inserted }, null, 2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
