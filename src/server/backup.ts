import { closeSync, lstatSync, openSync, readSync, realpathSync } from "node:fs";
import { chmod, copyFile, link, mkdir, mkdtemp, rm } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { backup as sqliteBackup, DatabaseSync } from "node:sqlite";

const sidecars = ["-wal", "-shm", "-journal"];
const sqliteHeader = Buffer.from("SQLite format 3\0");

function contains(directory: string, path: string): boolean {
  const child = relative(directory, path);
  return child !== "" && child !== ".." && !child.startsWith(`..${sep}`) && !isAbsolute(child);
}

function canonicalParent(path: string): string {
  if (lstatSync(path, { throwIfNoEntry: false })) return realpathSync(path);
  const parent = dirname(path);
  if (parent === path) throw new Error(`找不到可访问的父目录：${path}`);
  return join(canonicalParent(parent), basename(path));
}

function scopedPath(filename: string, directories: readonly string[]): string {
  const absolute = resolve(filename);
  const roots = directories.map((directory) => resolve(directory)).filter((directory) => contains(directory, absolute));
  if (roots.length === 0) throw new Error(`路径不在允许的数据目录：${absolute}`);
  const canonical = join(canonicalParent(dirname(absolute)), basename(absolute));
  if (!roots.some((directory) => contains(directory, canonical))) throw new Error(`路径不在允许的数据目录：${absolute}`);
  return canonical;
}

function firstExisting(paths: readonly string[]): string | undefined {
  return paths.find((path) => lstatSync(path, { throwIfNoEntry: false }));
}

function demandSqliteFile(path: string): void {
  if (!lstatSync(path, { throwIfNoEntry: false })?.isFile()) throw new Error(`SQLite 文件不存在或无效：${path}`);
  const descriptor = openSync(path, "r");
  try {
    const header = Buffer.alloc(sqliteHeader.length);
    if (readSync(descriptor, header, 0, header.length, 0) !== header.length || !header.equals(sqliteHeader)) {
      throw new Error(`SQLite 文件头无效：${path}`);
    }
  } finally {
    closeSync(descriptor);
  }
}

function demandEmptyTarget(source: string, target: string): void {
  const sourcePaths = [source, ...sidecars.map((suffix) => source + suffix)];
  if (sourcePaths.some((path) => relative(path, target) === "")) {
    throw new Error(`目标路径与源数据库或其附属文件冲突：${target}`);
  }
  const existing = firstExisting([target, ...sidecars.map((suffix) => target + suffix)]);
  if (existing) throw new Error(`目标文件或其附属文件已存在：${existing}`);
}

function demandOfflineBackup(path: string): void {
  const existing = firstExisting(sidecars.map((suffix) => path + suffix));
  if (existing) throw new Error(`备份含 SQLite 附属文件，无法按单文件恢复：${existing}`);
}

function verifySnapshot(path: string): void {
  demandSqliteFile(path);
  const database = new DatabaseSync(path);
  try {
    const journal = database.prepare("PRAGMA journal_mode = DELETE").get()?.journal_mode;
    if (journal !== "delete") throw new Error("无法生成自包含的 SQLite 文件");
    const integrity = database.prepare("PRAGMA integrity_check").all();
    if (integrity.length !== 1 || integrity[0].integrity_check !== "ok") throw new Error("SQLite 完整性检查失败");
  } finally {
    database.close();
  }
}

async function stageDatabase(
  source: string,
  target: string,
  directories: readonly string[],
  write: (path: string) => Promise<void>,
): Promise<string> {
  demandEmptyTarget(source, target);
  const parent = dirname(target);
  await mkdir(parent, { recursive: true });
  if (scopedPath(target, directories) !== target) throw new Error(`目标目录已改变：${target}`);
  const staging = await mkdtemp(join(parent, ".curve-db-"));
  try {
    const temporary = join(staging, "snapshot.sqlite");
    await write(temporary);
    await chmod(temporary, 0o600);
    verifySnapshot(temporary);
    if (scopedPath(target, directories) !== target) throw new Error(`目标目录已改变：${target}`);
    demandEmptyTarget(source, target);
    // Hard-link publication leaves the destination absent until the completed database is ready.
    await link(temporary, target);
    return target;
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

export async function backupDatabase(sourcePath: string, targetPath: string, directories: readonly string[]): Promise<string> {
  const source = scopedPath(sourcePath, directories);
  const target = scopedPath(targetPath, directories);
  demandSqliteFile(source);
  return stageDatabase(source, target, directories, async (temporary) => {
    const database = new DatabaseSync(source, { readOnly: true, timeout: 5000 });
    try {
      await sqliteBackup(database, temporary);
    } finally {
      database.close();
    }
  });
}

export async function restoreDatabase(backupPath: string, targetPath: string, directories: readonly string[]): Promise<string> {
  const source = scopedPath(backupPath, directories);
  const target = scopedPath(targetPath, directories);
  demandSqliteFile(source);
  demandOfflineBackup(source);
  return stageDatabase(source, target, directories, async (temporary) => {
    await copyFile(source, temporary);
    demandOfflineBackup(source);
  });
}
