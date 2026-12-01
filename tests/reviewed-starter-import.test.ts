import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { loadContent } from "../src/content/load.ts";
import { createN5Segmenter } from "../src/content/n5-segmentation.ts";
import { importStarterBatch, materialVersion, validateStarterBatch } from "../src/content/reviewed-starter-import.ts";

const fixturePath = "docs/reviews/n5/starter-import-approved.json";
const readReview = () => JSON.parse(readFileSync(fixturePath, "utf8"));
const readAudio = (path: string) => readFileSync(`content/${path}`);

test("已确认的三个起步课校验真实录音和判分，重复导入不会产生新记录", async (context) => {
  const database = new DatabaseSync(":memory:");
  context.after(() => database.close());
  const catalog = loadContent();
  const segment = await createN5Segmenter(catalog);
  const batch = validateStarterBatch(catalog, readReview(), readAudio, segment);
  assert.equal(batch.records.filter(({ kind }) => kind === "lesson").length, 3);
  assert.equal(batch.records.filter(({ kind }) => kind === "material").length, 9);
  assert.equal(batch.records.filter(({ kind }) => kind === "answer").length, 6);
  assert.ok(batch.records.some(({ kind, id }) => kind === "knowledge" && id === "w.水.1"));
  assert.equal(batch.records.find(({ id }) => id === "s.n5.w.049")?.kind, "material");

  assert.equal(importStarterBatch(database, batch), batch.records.length);
  assert.equal(importStarterBatch(database, validateStarterBatch(catalog, readReview(), readAudio, segment)), 0);
  const row = database.prepare("SELECT payload FROM reviewed_content_records WHERE kind = 'material' AND id = ?").get("s.n5.w.049");
  assert.equal(JSON.parse(String(row?.payload)).material.review.status, "approved");

  const revision = readReview();
  const revisedMaterial = catalog.materials.find(({ id }) => id === "s.starter.01.b")!;
  revisedMaterial.zh += "！";
  revision.materials.find(({ id }: { id: string }) => id === revisedMaterial.id).version = materialVersion(revisedMaterial);
  const next = validateStarterBatch(catalog, revision, readAudio, segment);
  assert.notEqual(next.version, batch.version);
  assert.equal(importStarterBatch(database, next), batch.records.length);
  assert.deepEqual(database.prepare("SELECT version FROM reviewed_content_batches ORDER BY rowid").all().map(({ version }) => version), [batch.version, next.version]);
});

test("正文、录音或作答审核已过期或不完整时拒绝整批", async () => {
  const catalog = loadContent();
  const segment = await createN5Segmenter(catalog);
  const changedCatalog = structuredClone(catalog);
  changedCatalog.materials.find(({ id }) => id === "s.starter.01.b")!.zh += "！";
  assert.throws(() => validateStarterBatch(changedCatalog, readReview(), readAudio, segment), /正文版本.*s\.starter\.01\.b/);
  assert.throws(() => validateStarterBatch(catalog, readReview(), () => Buffer.from("another recording"), segment), /录音指纹/);
  const missing = readReview();
  missing.answers.pop();
  assert.throws(() => validateStarterBatch(catalog, missing, readAudio, segment), /缺少作答审核/);
  const wrong = readReview();
  wrong.answers[0].romaji = "ashita desu";
  assert.throws(() => validateStarterBatch(catalog, wrong, readAudio, segment), /判分/);
  const changedSupport = structuredClone(catalog);
  changedSupport.explanations.find(({ id }) => id === "exp.w.水.1")!.body += "！";
  assert.throws(() => validateStarterBatch(changedSupport, readReview(), readAudio, segment), /讲解正文版本/);
});

test("学习者数据库已有应用表时拒绝写入内容批次", async (context) => {
  const database = new DatabaseSync(":memory:");
  context.after(() => database.close());
  database.exec("CREATE TABLE account_users(id TEXT PRIMARY KEY)");
  const catalog = loadContent();
  const batch = validateStarterBatch(catalog, readReview(), readAudio, await createN5Segmenter(catalog));
  assert.throws(() => importStarterBatch(database, batch), /内容库/);
  assert.deepEqual(database.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all().map(({ name }) => name), ["account_users"]);
});
