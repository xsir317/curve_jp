import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const importer = fileURLToPath(new URL("../tools/import-reviewed-n5-text.ts", import.meta.url));
const runImporter = (args: string[], options: { cwd?: string; env?: NodeJS.ProcessEnv } = {}) =>
  spawnSync(process.execPath, [importer, ...args], { encoding: "utf8", ...options });

test("N5 已审文字按稳定编号和现行复核版本入库，重复导入写入零条", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "curve-reviewed-n5-text-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  for (const source of ["content", "docs/content-staging/n5/full", "docs/reviews/n5/starter-quantities-dates"]) {
    cpSync(source, join(directory, source), { recursive: true, filter: (path) => !/\.(mp3|wav|m4a)$/iu.test(path) });
  }
  const path = join(directory, "staging.sqlite");
  const first = runImporter(["--database", path], { cwd: directory });
  assert.equal(first.status, 0, first.stderr);
  const report = JSON.parse(first.stdout);
  assert.deepEqual(report.records, {
    vocabulary: 686, grammar: 86, kanji: 539, concept: 18, starter: 31, material: 12, quantity: 18,
  });
  assert.equal(report.inserted, 1390);
  const firstSnapshot = readFileSync(path);
  const second = runImporter(["--database", path], { cwd: directory });
  assert.equal(second.status, 0, second.stderr);
  assert.deepEqual(JSON.parse(second.stdout), { ...report, inserted: 0 });
  assert.ok(firstSnapshot.equals(readFileSync(path)), "同版本重复导入保持数据库文件字节一致");

  const database = new DatabaseSync(path, { readOnly: true });
  try {
    const count = database.prepare("SELECT COUNT(*) AS records, COUNT(DISTINCT id) AS ids FROM reviewed_content_records").get();
    assert.equal(count?.records, 1390);
    assert.equal(count?.ids, 1390);
    const { payload: lesson } = database.prepare("SELECT payload FROM reviewed_content_records WHERE kind = 'starter' AND id = 'starter.04'").get()!;
    const staged = JSON.parse(String(lesson));
    assert.equal(staged.review.status, "approved");
    assert.equal(staged.review.version, "26469cbbfd97bf9f");
    assert.equal(staged.review.source, "docs/content-staging/n5/full/documents/curriculum.md");
    assert.equal(staged.content.dialogue[0].text, "はじめまして。私は学生です。");
    const { payload: word } = database.prepare("SELECT payload FROM reviewed_content_records WHERE kind = 'vocabulary' AND id = 'w.会う.1'").get()!;
    assert.ok(!("audio" in JSON.parse(String(word)).content));
    assert.equal(database.prepare("SELECT 1 FROM reviewed_content_records WHERE payload LIKE '%\"audio\":%' LIMIT 1").get(), undefined);
  } finally {
    database.close();
  }

  const table = join(directory, "docs/content-staging/n5/full/documents/curriculum.md");
  const content = readFileSync(table, "utf8");
  const after = content.split(/\r?\n/u).map((line) => line.startsWith("| \x60starter.04\x60 ·")
    ? line.replace(" | 通过 | ", " | 待复核 | ") : line).join("\n");
  assert.notEqual(after, content.replace(/\r\n/gu, "\n"));
  writeFileSync(table, after);
  const unapprovedDatabase = join(directory, "unapproved.sqlite");
  const refused = runImporter(["--database", unapprovedDatabase], { cwd: directory });
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /当前版本待复核.*starter\.04/u);
  assert.equal(existsSync(unapprovedDatabase), false);
});

test("N5 文字批次拒绝学习数据库及未初始化的在线数据库路径", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "curve-n5-live-db-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, "learner.sqlite");
  const database = new DatabaseSync(path);
  database.exec("CREATE TABLE account_users (id TEXT PRIMARY KEY)");
  database.close();
  const rejected = runImporter(["--database", path]);
  assert.notEqual(rejected.status, 0);
  assert.match(rejected.stderr, /目标不是 Curve 内容库/u);

  const emptyLive = join(directory, "not-created.sqlite");
  const configured = runImporter(["--database", emptyLive], { env: { ...process.env, CURVE_DB_PATH: emptyLive } });
  assert.notEqual(configured.status, 0);
  assert.match(configured.stderr, /请选择单独的内容 SQLite 文件/u);
  assert.equal(existsSync(emptyLive), false);
});
