import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { mediaCatalogFilename, parseMediaRecommendations } from "../src/content/media-recommendations.ts";

const digestPattern = /^[0-9a-f]{64}$/u;
const sha256 = (content: Buffer) => createHash("sha256").update(content).digest("hex");

function readIfPresent(path: string) {
  try {
    return readFileSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return undefined;
  }
}

function atomicWrite(path: string, content: Buffer) {
  const stagingPath = join(dirname(path), `.${basename(path)}-${randomUUID()}`);
  try {
    writeFileSync(stagingPath, content, { flag: "wx", mode: 0o644, flush: true });
    renameSync(stagingPath, path);
  } finally {
    rmSync(stagingPath, { force: true });
  }
}

function retainRevision(directory: string, digest: string, content: Buffer) {
  const path = join(directory, `${digest}.json`);
  const retained = readIfPresent(path);
  if (!retained) atomicWrite(path, content);
  else if (!retained.equals(content)) throw new Error(`清单归档校验失败 ${digest}`);
}

function publish(directory: string, action: "publish" | "rollback", source: string) {
  const revisions = join(directory, "revisions");
  if (action === "rollback" && !digestPattern.test(source)) throw new Error("回退版本应为 SHA-256");
  const content = readFileSync(action === "publish" ? source : join(revisions, `${source}.json`));
  const digest = sha256(content);
  if (action === "rollback" && digest !== source) throw new Error(`清单归档校验失败 ${source}`);
  const works = parseMediaRecommendations(JSON.parse(content.toString("utf8"))).length;

  const lock = join(directory, ".publish-lock");
  mkdirSync(lock);
  try {
    const active = join(directory, mediaCatalogFilename);
    const previous = readIfPresent(active);
    const previousSha256 = previous ? sha256(previous) : null;
    mkdirSync(revisions, { recursive: true });
    if (previous && previousSha256) retainRevision(revisions, previousSha256, previous);
    retainRevision(revisions, digest, content);
    if (digest !== previousSha256) atomicWrite(active, content);
    return { sha256: digest, previousSha256, works };
  } finally {
    rmdirSync(lock);
  }
}

const [action, directory, source, ...extra] = process.argv.slice(2);
if ((action !== "publish" && action !== "rollback") || !directory || !source || extra.length) {
  console.error("Usage: publish-media-catalog.ts publish <directory> <candidate.json> | rollback <directory> <sha256>");
  process.exitCode = 1;
} else {
  try {
    console.log(JSON.stringify(publish(directory, action, source)));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
