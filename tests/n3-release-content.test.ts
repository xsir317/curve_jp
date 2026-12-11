import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { GET as health } from "../src/app/api/health/route.ts";
import { getN3Course, getN3FormalStudyCourse, loadN3Course, N3_CONTENT_BATCH_ID, N3_COURSE_RECORD_ID } from "../src/content/n3-course.ts";
import { createReviewedContentBatch, importReviewedContentBatch, reviewedContentDigest } from "../src/content/reviewed-content-db.ts";
import type { N3Course } from "../src/domain/n4-study.ts";

function fixture(context: TestContext, courseStatus = "approved", recordStatus = "approved") {
  const directory = mkdtempSync(join(tmpdir(), "curve-n3-release-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const databaseName = "n3-reviewed-course.sqlite";
  const noticeName = "NOTICE.md";
  const file = join(directory, databaseName);
  const notice = join(directory, noticeName);
  const modules: N3Course["modules"] = [{ id: "N3-M01", title: "文字模块", lessons: [{
    id: "n3-m01-l01", title: "文字试课",
    cards: [{ id: "card", kind: "vocabulary", title: "覚ます", explanation: "使恢复清醒", pointIds: ["w.覚ます"], examples: [] }],
    questions: [{
      id: "question", cardId: "card", kind: "reading", item: "w.覚ます", dimension: "读音",
      prompt: "覚ます", accepted: ["さます"], feedback: "さます",
    }],
  }] }];
  const course = { version: reviewedContentDigest(modules), modules };
  const coursePayload = { review: { status: courseStatus }, content: course };
  const recordPayload = { review: { status: recordStatus }, content: { text: "复核样本" } };
  const pointPayload = { review: { status: recordStatus }, content: {
    id: "w.覚ます", levels: ["N3"], type: "word", form: "覚ます", reading: "さます", sense: "使恢复清醒",
    zh_relation: "无对应", zh_trap: "不要混同「醒める」。", usage: [], corpus_freq: {}, explanation_id: "ex.覚ます",
    relations: { prereq: ["w.目"], confusable: ["w.醒める"], composed_of: ["kr.覚.さ"] },
  } };
  const batch = createReviewedContentBatch(N3_CONTENT_BATCH_ID, [], [
    { kind: "course", id: N3_COURSE_RECORD_ID, version: reviewedContentDigest(coursePayload), payload: coursePayload },
    { kind: "material", id: "example", version: reviewedContentDigest(recordPayload), payload: recordPayload },
    { kind: "point", id: "w.覚ます", version: reviewedContentDigest(pointPayload), payload: pointPayload },
  ]);
  const database = new DatabaseSync(file);
  try {
    importReviewedContentBatch(database, batch);
  } finally {
    database.close();
  }
  writeFileSync(notice, "Test course attribution\n");
  const digest = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");
  const manifest = {
    schemaVersion: 1, level: "N3", status: "approved", version: course.version, batchVersion: batch.version,
    sqlite: { path: databaseName, sha256: digest(file) },
    attribution: { path: noticeName, sha256: digest(notice) },
  };
  const writeManifest = (value: unknown) => writeFileSync(join(directory, "manifest.json"), JSON.stringify(value));
  writeManifest(manifest);
  const environment = { NODE_ENV: "production", CURVE_N3_CONTENT_DIR: directory, CURVE_CONTENT_SCOPE: "trial" } satisfies NodeJS.ProcessEnv;
  return { course, environment, file, notice, manifest, writeManifest };
}

test("生产 N3 仅开放已挂载的邀请试用文字包", (context) => {
  const { course, environment, file } = fixture(context);
  assert.deepEqual(getN3Course(environment), course);
  assert.equal(getN3Course({ NODE_ENV: "production" }), null);
  assert.equal(getN3Course({ ...environment, CURVE_CONTENT_SCOPE: "published" }), null);
  assert.equal(getN3Course({ NODE_ENV: "production", CURVE_CONTENT_SCOPE: "trial", CURVE_N3_CONTENT_DB: file }), null);
  assert.throws(() => loadN3Course(file), /草稿/u);
});

test("N3 共用课程保留已审知识点的中文关系和跨级引用", (context) => {
  const { course, environment } = fixture(context);
  const canonical = getN3FormalStudyCourse(environment);
  assert.ok(canonical);
  assert.equal(canonical.version, course.version);
  const [card] = canonical.modules[0].lessons[0].cards;
  assert.equal(card.zhRelation, "无对应");
  assert.equal(card.zhTrap, "不要混同「醒める」。");
  assert.deepEqual(card.prerequisites, ["w.目"]);
  assert.deepEqual(card.confusable, ["w.醒める"]);
  assert.deepEqual(card.composedOf, ["kr.覚.さ"]);
  assert.deepEqual(getN3Course(environment), course);
});

test("N3 正式内容包拒绝草稿记录、版本不一致和带 SQLite 附属文件的内容库", (context) => {
  assert.throws(() => getN3Course(fixture(context, "draft").environment), /已审核/u);
  assert.throws(() => getN3Course(fixture(context, "approved", "draft").environment), /已审核/u);
  const release = fixture(context);
  release.writeManifest({ ...release.manifest, batchVersion: "1".repeat(64) });
  assert.throws(() => getN3Course(release.environment), /批次版本/u);
  release.writeManifest({ ...release.manifest, version: "1".repeat(64) });
  assert.throws(() => getN3Course(release.environment), /课程版本/u);
  release.writeManifest(release.manifest);
  assert.deepEqual(getN3Course(release.environment), release.course);
  writeFileSync(`${release.file}-wal`, "unexpected sidecar");
  assert.throws(() => getN3Course(release.environment), /附属文件/u);
});

test("N3 正式文字包被改写后会使就绪检查失败", async (context) => {
  const { environment, file, notice } = fixture(context);
  const currentEnvironment = { ...environment, NODE_ENV: "development", CURVE_REQUIRED_COURSES: "N3", CURVE_DB_PATH: ":memory:" };
  const originals = new Map(Object.keys(currentEnvironment).map((key) => [key, process.env[key]]));
  context.after(() => {
    for (const [key, original] of originals) {
      if (original === undefined) delete process.env[key];
      else process.env[key] = original;
    }
  });
  Object.assign(process.env, currentEnvironment);
  context.mock.method(console, "error", () => {});
  assert.equal(health().status, 200);
  const attributed = readFileSync(notice);
  appendFileSync(notice, "corrupted\n");
  assert.throws(() => getN3Course(environment), /摘要/u);
  writeFileSync(notice, attributed);
  appendFileSync(file, "corrupted\n");
  const failure = health();
  assert.equal(failure.status, 503);
  assert.deepEqual(await failure.json(), { status: "unavailable" });
  process.env.CURVE_CONTENT_SCOPE = "published";
  assert.equal(health().status, 200);
});
