import { createHash } from "node:crypto";
import {
  chmodSync, closeSync, constants, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync,
  readFileSync, realpathSync, renameSync, rmSync, unlinkSync, writeFileSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { verifyN5AudioPackage } from "../src/content/n5-audio-package.ts";

const manifestName = "manifest.json";
const databaseName = "n5-content.sqlite";
const deltaName = "delta.json";
const mp3 = z.string().regex(/^[a-f0-9]{64}\.mp3$/u);
const sha256 = z.string().regex(/^[a-f0-9]{64}$/u);
const DeltaIndex = z.strictObject({
  format: z.literal(1),
  baselineManifest: sha256,
  targetManifest: sha256,
  audio: z.array(mp3).min(1).refine((files) => new Set(files).size === files.length),
});

const fileHash = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");
const copy = (from: string, to: string) => copyFileSync(from, to, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE);

function tree(directory: string, fileNames: string[]) {
  if (!lstatSync(directory).isDirectory()) throw new Error("内容根目录必须为普通目录");
  const root = realpathSync(directory);
  const allowed = new Set(["audio", ...fileNames]);
  const actual = readdirSync(root);
  if (actual.length !== allowed.size || actual.some((name) => !allowed.has(name)) ||
    fileNames.some((name) => !lstatSync(join(root, name)).isFile())) throw new Error("内容目录包含缺失或无效的成员");
  const audio = join(root, "audio");
  if (!lstatSync(audio).isDirectory()) throw new Error("音频目录必须为普通目录");
  const files = readdirSync(audio).sort();
  if (files.some((name) => !mp3.safeParse(name).success || !lstatSync(join(audio, name)).isFile())) {
    throw new Error("音频目录包含无效文件");
  }
  return { root, audio, files: new Set(files), manifestHash: fileHash(join(root, manifestName)) };
}

function verified(directory: string) {
  const input = tree(directory, [manifestName, databaseName]);
  verifyN5AudioPackage(input.root);
  return input;
}

function ensureAbsent(path: string) {
  try {
    lstatSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  throw new Error(`内容目标已存在 ${path}`);
}

function inside(directory: string, path: string) {
  const offset = relative(directory, path);
  return !isAbsolute(offset) && offset !== ".." && !offset.startsWith(".." + sep);
}

function newDirectory<T>(destination: string, inputs: readonly string[], build: (staging: string) => T): T {
  const path = resolve(destination);
  const parent = realpathSync(dirname(path));
  const output = join(parent, basename(path));
  if (inputs.some((input) => inside(input, output))) throw new Error("目标不可写入输入内容目录");
  ensureAbsent(output);
  const lock = join(parent, `.${basename(path)}.lock`);
  const fd = openSync(lock, "wx", 0o600);
  try {
    const staging = mkdtempSync(join(parent, `.${basename(path)}-`));
    try {
      mkdirSync(join(staging, "audio"));
      const result = build(staging);
      ensureAbsent(output);
      renameSync(staging, output);
      return result;
    } finally {
      if (existsSync(staging)) {
        if (process.platform !== "win32") {
          chmodSync(staging, 0o700);
          if (existsSync(join(staging, "audio"))) chmodSync(join(staging, "audio"), 0o700);
        }
        rmSync(staging, { recursive: true });
      }
    }
  } finally {
    closeSync(fd);
    unlinkSync(lock);
  }
}

function stats(baseline: Set<string>, target: Set<string>) {
  const added = [...target].filter((name) => !baseline.has(name));
  return { added, transferred: added.length, reused: target.size - added.length,
    retired: [...baseline].filter((name) => !target.has(name)).length };
}

export function createN5ContentDelta(baseline: string, target: string, output: string) {
  const old = verified(baseline);
  const next = verified(target);
  const { added, ...changes } = stats(old.files, next.files);
  return newDirectory(output, [old.root, next.root], (staging) => {
    for (const name of [manifestName, databaseName]) copy(join(next.root, name), join(staging, name));
    for (const name of added) copy(join(next.audio, name), join(staging, "audio", name));
    const index = DeltaIndex.parse({ format: 1, baselineManifest: old.manifestHash, targetManifest: next.manifestHash, audio: [...next.files] });
    writeFileSync(join(staging, deltaName), JSON.stringify(index, null, 2) + "\n", { flag: "wx" });
    return changes;
  });
}

export function stageN5ContentDelta(baseline: string, delta: string, output: string) {
  const old = verified(baseline);
  const change = tree(delta, [manifestName, databaseName, deltaName]);
  const index = DeltaIndex.parse(JSON.parse(readFileSync(join(change.root, deltaName), "utf8")));
  if (old.manifestHash !== index.baselineManifest) throw new Error("基线清单指纹与差量不符");
  if (change.manifestHash !== index.targetManifest) throw new Error("目标清单指纹与差量不符");
  const { added, ...changes } = stats(old.files, new Set(index.audio));
  if (change.files.size !== added.length || added.some((name) => !change.files.has(name))) {
    throw new Error("差量 MP3 集合与目标不符");
  }
  return newDirectory(output, [old.root, change.root], (staging) => {
    for (const name of [manifestName, databaseName]) copy(join(change.root, name), join(staging, name));
    for (const name of index.audio) copy(join(change.files.has(name) ? change.audio : old.audio, name), join(staging, "audio", name));
    verifyN5AudioPackage(staging);
    if (process.platform !== "win32") {
      for (const name of index.audio) chmodSync(join(staging, "audio", name), 0o444);
      for (const name of [manifestName, databaseName]) chmodSync(join(staging, name), 0o444);
      chmodSync(join(staging, "audio"), 0o555);
      chmodSync(staging, 0o555);
    }
    return changes;
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [action, baseline, input, output] = process.argv.slice(2);
  try {
    if (process.argv.length !== 6 || (action !== "create" && action !== "stage")) {
      throw new Error("用法 node tools/n5-content-delta.ts <create|stage> <基线包> <目标包或差量> <新目录>");
    }
    console.log(JSON.stringify((action === "create" ? createN5ContentDelta : stageN5ContentDelta)(baseline, input, output)));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
