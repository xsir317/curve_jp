import { createHash } from "node:crypto";
import {
  chmodSync, closeSync, constants, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync,
  readdirSync, readFileSync, realpathSync, renameSync, rmSync, unlinkSync, writeFileSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { buildN5TeachingCatalog, checkContentReferences, readN5TeachingCatalog } from "../src/content/load.ts";
import { verifyN5AudioPackage } from "../src/content/n5-audio-package.ts";
import { buildN5FixedListeningSupplement, readN5FixedListeningMappings } from "../src/content/n5-fixed-listening-supplement.ts";
import { readMountedN5Text } from "../src/content/n5-mounted-content.ts";
import { writeN5TeachingSnapshot } from "../src/content/n5-teaching-db.ts";
import { importReviewedContentBatch } from "../src/content/reviewed-content-db.ts";

const readContent = (file: string): unknown => JSON.parse(readFileSync(resolve("content", file), "utf8"));

function ensureNew(path: string) {
  try {
    lstatSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  throw new Error("正式内容包输出目录已存在 " + path);
}

export function materializeN5TeachingPackage(baseline: string, outputDirectory: string) {
  const source = realpathSync(baseline);
  const manifest = verifyN5AudioPackage(source);
  const absoluteOutput = resolve(outputDirectory);
  const parent = realpathSync(dirname(absoluteOutput));
  const output = join(parent, basename(absoluteOutput));
  const offset = relative(source, output);
  if (!isAbsolute(offset) && offset !== ".." && !offset.startsWith(".." + sep)) {
    throw new Error("正式内容包输出必须在复核基线目录以外");
  }
  ensureNew(output);

  const lock = join(parent, `.${basename(output)}.lock`);
  const fd = openSync(lock, "wx", 0o600);
  try {
    const { catalog: original, coverage } = buildN5TeachingCatalog(source);
    const passages = readMountedN5Text(source, "material");
    const { catalog, batch } = buildN5FixedListeningSupplement(original, manifest.textBatch.version, passages,
      readContent("n5-fixed-listening-supplements.json"), readContent("n5-fixed-listening-prerequisites-reviewed.json"));
    checkContentReferences(catalog);
    const staging = mkdtempSync(join(parent, `.${basename(output)}-`));
    try {
      const databasePath = join(staging, manifest.database.file);
      copyFileSync(join(source, manifest.database.file), databasePath, constants.COPYFILE_EXCL);
      const database = new DatabaseSync(databasePath);
      const version = { text: manifest.textBatch.version, audio: manifest.audioBatch.version };
      let counts: ReturnType<typeof writeN5TeachingSnapshot>;
      try {
        importReviewedContentBatch(database, batch);
        counts = writeN5TeachingSnapshot(database, version, catalog);
        readN5FixedListeningMappings(database, version.text, passages);
        if (database.prepare("PRAGMA quick_check").get()?.quick_check !== "ok" ||
            database.prepare("PRAGMA foreign_key_check").all().length) throw new Error("正式教学库完整性检查失败");
      } finally {
        database.close();
      }
      const audio = join(staging, "audio");
      mkdirSync(audio);
      for (const filename of readdirSync(join(source, "audio"))) {
        copyFileSync(join(source, "audio", filename), join(audio, filename), constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE);
      }
      const sha256 = createHash("sha256").update(readFileSync(databasePath)).digest("hex");
      writeFileSync(join(staging, "manifest.json"), JSON.stringify({ ...manifest,
        database: { ...manifest.database, sha256 } }, null, 2) + "\n", { flag: "wx" });
      const saved = readN5TeachingCatalog(staging);
      if (!saved || !isDeepStrictEqual(saved, JSON.parse(JSON.stringify(catalog)))) throw new Error("正式教学目录回读与写入内容不符");
      if (process.platform !== "win32") {
        for (const filename of readdirSync(audio)) chmodSync(join(audio, filename), 0o444);
        chmodSync(databasePath, 0o444);
        chmodSync(join(staging, "manifest.json"), 0o444);
        chmodSync(audio, 0o555);
        chmodSync(staging, 0o555);
      }
      ensureNew(output);
      renameSync(staging, output);
      return { output, database: manifest.database.file, sha256, reviewed: coverage, supplement: batch.records.length, audio: manifest.audioBatch.records,
        recordings: manifest.recordings, catalog: counts };
    } finally {
      if (existsSync(staging)) {
        if (process.platform !== "win32") {
          chmodSync(staging, 0o700);
          const audio = join(staging, "audio");
          if (existsSync(audio)) chmodSync(audio, 0o700);
        }
        rmSync(staging, { recursive: true });
      }
    }
  } finally {
    closeSync(fd);
    unlinkSync(lock);
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    if (process.argv.length !== 4) throw new Error("用法 node tools/materialize-n5-teaching-package.ts <已审基线包> <新正式内容目录>");
    console.log(JSON.stringify(materializeN5TeachingPackage(process.argv[2], process.argv[3]), null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.stack : error);
    process.exitCode = 1;
  }
}
