import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { backupDatabase, restoreDatabase } from "../src/server/backup.ts";

function fixture(testContext: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "curve-backup-test-"));
  const scoped = join(root, "data");
  mkdirSync(scoped);
  testContext.after(() => rmSync(root, { recursive: true, force: true }));
  return { root, scoped, directories: [scoped], live: join(scoped, "live.sqlite") };
}

function createDatabase(path: string) {
  const database = new DatabaseSync(path);
  database.exec("CREATE TABLE records (value TEXT NOT NULL); INSERT INTO records VALUES ('committed')");
  return database;
}

function inspectDatabase(path: string) {
  const database = new DatabaseSync(path, { readOnly: true });
  try {
    return {
      values: database.prepare("SELECT value FROM records ORDER BY rowid").all().map(({ value }) => value),
      integrity: database.prepare("PRAGMA integrity_check").get()?.integrity_check,
      journal: database.prepare("PRAGMA journal_mode").get()?.journal_mode,
    };
  } finally {
    database.close();
  }
}

test("在线备份包含 WAL 里已提交的数据，排除未提交的数据，与源数据库独立", async (context) => {
  const { scoped, directories, live } = fixture(context);
  const database = new DatabaseSync(live);
  try {
    database.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA wal_autocheckpoint = 0;
      CREATE TABLE records (value TEXT NOT NULL);
      INSERT INTO records VALUES ('committed');
      BEGIN;
      INSERT INTO records VALUES ('uncommitted');
    `);
    assert.equal(existsSync(`${live}-wal`), true);
    const target = join(scoped, "backups", "snapshot.sqlite");
    assert.equal(await backupDatabase(live, target, directories), target);
    assert.deepEqual(inspectDatabase(target), { values: ["committed"], integrity: "ok", journal: "delete" });
    assert.equal(existsSync(`${target}-wal`), false);
    assert.equal(existsSync(`${target}-shm`), false);
    database.exec("COMMIT; INSERT INTO records VALUES ('later')");
    assert.deepEqual(inspectDatabase(target).values, ["committed"]);
  } finally {
    database.close();
  }
});

test("恢复到新的独立数据库，不改变原库和备份", async (context) => {
  const { scoped, directories, live } = fixture(context);
  createDatabase(live).close();
  const snapshot = join(scoped, "snapshot.sqlite");
  await backupDatabase(live, snapshot, directories);
  const bytes = readFileSync(snapshot);
  const recovered = join(scoped, "recoveries", "candidate.sqlite");
  assert.equal(await restoreDatabase(snapshot, recovered, directories), recovered);
  assert.deepEqual(inspectDatabase(recovered), inspectDatabase(live));
  assert.deepEqual(readFileSync(snapshot), bytes);
  assert.deepEqual(readFileSync(recovered), bytes);
});

test("两个操作都拒绝已有文件、附属文件和目录外的路径", async (context) => {
  const { root, scoped, directories, live } = fixture(context);
  createDatabase(live).close();
  const target = join(scoped, "target.sqlite");
  const outOfScope = join(root, "outside.sqlite");
  for (const transfer of [backupDatabase, restoreDatabase]) {
    await assert.rejects(transfer(live, outOfScope, directories), /允许的数据目录/);
  }
  writeFileSync(target, "existing");
  for (const transfer of [backupDatabase, restoreDatabase]) {
    await assert.rejects(transfer(live, target, directories), /已存在/);
    assert.equal(readFileSync(target, "utf8"), "existing");
  }
  for (const suffix of ["-wal", "-shm", "-journal"]) {
    const next = join(scoped, `target${suffix}.sqlite`);
    writeFileSync(next + suffix, "existing sidecar");
    for (const transfer of [backupDatabase, restoreDatabase]) {
      await assert.rejects(transfer(live, next, directories), /已存在/);
      assert.equal(existsSync(next), false);
    }
  }
  const redirect = join(scoped, "outside");
  symlinkSync(root, redirect, "junction");
  await assert.rejects(backupDatabase(live, join(redirect, "outside.sqlite"), directories), /允许的数据目录/);
  assert.equal(existsSync(outOfScope), false);
  await assert.rejects(backupDatabase(live, `${live}-wal`, directories), /源数据库/);
  assert.equal(existsSync(`${live}-wal`), false);
});

test("拒绝损坏、空文件和有附属文件的恢复源，失败后没有可误用的输出", async (context) => {
  const { scoped, directories, live } = fixture(context);
  createDatabase(live).close();
  const bad = join(scoped, "bad.sqlite");
  const corrupted = Buffer.alloc(4096);
  corrupted.write("SQLite format 3\0");
  writeFileSync(bad, corrupted);
  const target = join(scoped, "output.sqlite");
  await assert.rejects(backupDatabase(bad, target, directories));
  await assert.rejects(restoreDatabase(bad, target, directories));
  writeFileSync(bad, "");
  await assert.rejects(restoreDatabase(bad, target, directories), /SQLite/);
  writeFileSync(`${live}-wal`, "detached journal");
  await assert.rejects(restoreDatabase(live, target, directories), /附属文件/);
  assert.deepEqual(readdirSync(scoped).sort(), ["bad.sqlite", "live.sqlite", "live.sqlite-wal"]);
});

test("同时写同一个目标时至多发布一份有效备份", async (context) => {
  const { scoped, directories, live } = fixture(context);
  createDatabase(live).close();
  const target = join(scoped, "snapshot.sqlite");
  const outcomes = await Promise.allSettled([
    backupDatabase(live, target, directories),
    backupDatabase(live, target, directories),
  ]);
  assert.equal(outcomes.filter(({ status }) => status === "fulfilled").length, 1);
  assert.equal(inspectDatabase(target).integrity, "ok");
  assert.deepEqual(readdirSync(scoped).sort(), ["live.sqlite", "snapshot.sqlite"]);
});

test("CLI 使用配置的数据库，参数错误和覆盖请求返回非零状态", (context) => {
  const { scoped, live } = fixture(context);
  createDatabase(live).close();
  const snapshot = join(scoped, "snapshot.sqlite");
  const restored = join(scoped, "restored.sqlite");
  const file = fileURLToPath(new URL("../src/server/backup-cli.ts", import.meta.url));
  const run = (...args: string[]) => spawnSync(process.execPath, [file, ...args], {
    env: { ...process.env, CURVE_DB_PATH: live },
    encoding: "utf8",
  });

  assert.equal(run("backup").status, 1);
  assert.equal(run("backup", snapshot).stdout.trim(), snapshot);
  assert.equal(run("backup", snapshot).status, 1);
  assert.equal(run("restore", snapshot, restored).stdout.trim(), restored);
  assert.equal(inspectDatabase(restored).integrity, "ok");
});
