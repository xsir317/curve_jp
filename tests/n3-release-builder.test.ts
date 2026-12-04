import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import {
  buildFullN3Content, readFullN3Sources, writeN3CoursePackage,
} from "../tools/build-n3-course.ts";

test("N3 正式包以相同课次和判分生成已审版本，可按字节重建", (context) => {
  const root = mkdtempSync(join(tmpdir(), "curve-n3-package-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const first = join(root, "first");
  const second = join(root, "second");
  const { course } = buildFullN3Content(readFullN3Sources());
  const manifest = writeN3CoursePackage(first);
  assert.deepEqual(writeN3CoursePackage(second), manifest);
  assert.throws(() => writeN3CoursePackage(first), /已存在|新目录/u);
  assert.equal(manifest.level, "N3");
  assert.equal(manifest.status, "approved");
  assert.equal(manifest.version, course.version);
  assert.deepEqual(JSON.parse(readFileSync(join(first, "manifest.json"), "utf8")), manifest);
  if (process.platform !== "win32") {
    assert.equal(statSync(first).mode & 0o777, 0o755);
    for (const file of ["manifest.json", manifest.sqlite.path, manifest.attribution.path]) {
      assert.equal(statSync(join(first, file)).mode & 0o777, 0o644);
    }
  }
  for (const { path, sha256 } of [manifest.sqlite, manifest.attribution]) {
    const bytes = readFileSync(join(first, path));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), sha256);
    assert.deepEqual(readFileSync(join(second, path)), bytes);
  }
  assert.match(readFileSync(join(first, manifest.attribution.path), "utf8"), /CC BY-SA 4\.0/u);

  const database = new DatabaseSync(join(first, manifest.sqlite.path), { readOnly: true });
  try {
    assert.deepEqual({ ...database.prepare(`SELECT COUNT(*) AS total, MIN(version) AS version
      FROM reviewed_content_batches`).get() }, { total: 1, version: manifest.batchVersion });
    assert.equal(database.prepare(`SELECT COUNT(*) AS invalid FROM reviewed_content_records
      WHERE json_extract(payload, '$.review.status') IS NOT 'approved'`).get()?.invalid, 0);
    const record = database.prepare("SELECT payload FROM reviewed_content_records WHERE kind = 'course'").get();
    assert.deepEqual(JSON.parse(String(record?.payload)), { review: { status: "approved" }, content: course });
    const revised = database.prepare("SELECT payload FROM reviewed_content_records WHERE kind = 'card' AND id = ?")
      .get("card.n3.cc270e7f06");
    const { status, source, line, firstRound } = JSON.parse(String(revised?.payload)).review;
    assert.equal(status, "approved");
    assert.equal(source, "docs/content-staging/n3/draft/expansion/09-m01.md");
    assert.equal(firstRound, "已修订");
    assert.match(readFileSync(source, "utf8").split(/\r?\n/u)[line - 1], /cc270e7f06/u);
    const updatedReading = database.prepare(`SELECT payload FROM reviewed_content_records WHERE kind = 'exercise'
      AND json_extract(payload, '$.content.item') = 'w.n3.070d8af6f7'
      AND json_extract(payload, '$.content.dimension') = '读音'`).get();
    assert.ok(updatedReading);
    const { review } = JSON.parse(String(updatedReading.payload));
    assert.equal(review.status, "approved");
    assert.equal(review.approvalBasis, "project-owner-2026-12-05");
    assert.equal(review.externalReview, "pending");
  } finally {
    database.close();
  }
});

test("N3 正式包拒绝未通过复核的阅读材料", (context) => {
  const root = mkdtempSync(join(tmpdir(), "curve-n3-package-source-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const notice = "content-archive/n3/NOTICE.md";
  for (const path of [...readFullN3Sources().sourcePaths, notice]) {
    const target = join(root, path);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(path, target);
  }
  const scenes = join(root, "docs/content-staging/n3/draft/scenes.md");
  const source = readFileSync(scenes, "utf8");
  writeFileSync(scenes, source.replace("| N3-M01 | 5 | 3 | 正确 |", "| N3-M01 | 5 | 3 | 待复核 |"));
  const target = join(root, "package");
  assert.throws(() => writeN3CoursePackage(target, root), /scenes\.md 第 \d+ 行.*待复核/u);
  assert.equal(existsSync(target), false);
});
