import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { loadAdvancedCourses } from "../src/content/advanced-course.ts";
import { buildAdvancedContent, writeAdvancedDatabase } from "../tools/build-advanced-courses.ts";

test("已定稿基础 16 批在增补版仍保留原课次和题号，重导结果幂等", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "curve-advanced-course-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const file = join(directory, "course.sqlite");
  const { batch } = buildAdvancedContent();
  assert.equal(writeAdvancedDatabase(file, batch), batch.records.length);
  assert.equal(writeAdvancedDatabase(file, batch), 0);
  const loaded = loadAdvancedCourses(file);
  for (const [level, cardCount, questionCount] of [["N2", 454, 393], ["N1", 459, 412]] as const) {
    const course = loaded[level];
    const core = course.modules.filter(({ id }) => id.startsWith(`${level}-M`));
    assert.equal(core.length, 8);
    const lessons = core.flatMap(({ lessons }) => lessons);
    assert.equal(lessons.length, 24);
    assert.equal(lessons.flatMap(({ cards }) => cards).length, cardCount);
    assert.equal(lessons.flatMap(({ questions }) => questions).length, questionCount);
  }
  const questions = loaded.N2.modules.flatMap(({ lessons }) => lessons.flatMap(({ questions }) => questions));
  const reorder = questions.find(({ id }) => id === "N2-M01-Q05");
  assert.ok(reorder);
  assert.ok(reorder.accepted.includes("DBAC"));
  assert.match(reorder.prompt, /A 何を優先/u);
  const table = questions.find(({ id }) => id === "N2-M08-Q40");
  assert.match(table?.prompt ?? "", /前日までに申し込んでください/u);
  assert.match(table?.prompt ?? "", /D室　／　17:00～19:00　／　必要/u);
  assert.doesNotMatch(table?.prompt ?? "", /参考译文|最迟应在使用日前/u);
  const n1Cards = loaded.N1.modules.flatMap(({ lessons }) => lessons.flatMap(({ cards }) => cards));
  const n2Cards = loaded.N2.modules.flatMap(({ lessons }) => lessons.flatMap(({ cards }) => cards));
  const shared = n2Cards.find(({ id }) => id === "card.n2-m01-v11")?.pointIds?.[0];
  const timeAndRoute = n1Cards.find(({ id }) => id === "card.n1-m08-v03");
  assert.equal(timeAndRoute?.pointIds?.length, 2);
  assert.equal(timeAndRoute.pointIds?.[0], shared);
  const durationQuestion = loaded.N1.modules.flatMap(({ lessons }) => lessons.flatMap(({ questions }) => questions))
    .find(({ id }) => id === "N1-M08-Q14");
  assert.equal(durationQuestion?.item, shared);

  const receipt = "docs/reviews/2026-12-06-n1-n2-r10-supplement-review.md";
  const exerciseReceipt = (id: string) => {
    const exercise = batch.records.find((record) => record.kind === "exercise" && record.id === id);
    assert.ok(exercise);
    return (exercise.payload as { review: { version: string } }).review.version;
  };
  assert.ok(batch.sources.includes(receipt));
  for (const id of ["N1-M07-Q61", "N2-M02-Q49", "N2-M07-Q48", "N2-M08-Q48"]) {
    assert.equal(exerciseReceipt(id), receipt);
  }
  assert.equal(exerciseReceipt("N2-M02-Q48"), "docs/reviews/2026-12-05-n2-m02-review.md");
});
