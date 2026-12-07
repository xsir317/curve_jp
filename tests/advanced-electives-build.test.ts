import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import test from "node:test";
import { readAdvancedCourseContent } from "../src/content/advanced-course.ts";
import { writeAdvancedDatabase } from "../tools/build-advanced-courses.ts";
import { buildAdvancedElectives } from "../tools/build-advanced-electives.ts";

test("457 条已审选修词卡全部编课，沿用基础包及既有同词读音练习", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "curve-advanced-electives-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const baseline = join(directory, "r17.sqlite");
  const output = join(directory, "electives.sqlite");
  writeFileSync(baseline, gunzipSync(readFileSync("content-archive/advanced/advanced-reviewed-r17.sqlite.gz")));
  const original = readAdvancedCourseContent(baseline);
  const { batch } = buildAdvancedElectives(baseline);
  assert.equal(writeAdvancedDatabase(output, batch), batch.records.length);
  assert.equal(writeAdvancedDatabase(output, batch), 0);
  const compiled = readAdvancedCourseContent(output);
  for (const [level, cardCount, readingCount] of [["N2", 159, 139], ["N1", 298, 254]] as const) {
    const before = original.courses[level];
    const after = compiled.courses[level];
    assert.equal(after.copyFrom, before.copyFrom);
    assert.deepEqual(after.choiceCopy, before.choiceCopy);
    assert.deepEqual(after.content.modules.slice(0, before.content.modules.length), before.content.modules);
    const added = after.content.modules.slice(before.content.modules.length);
    const lessons = added.flatMap(({ lessons }) => lessons);
    const cards = lessons.flatMap(({ cards }) => cards);
    const questions = lessons.flatMap(({ questions }) => questions);
    assert.equal(cards.length, cardCount);
    assert.equal(questions.length, cardCount);
    assert.equal(new Set(cards.map(({ id }) => id)).size, cardCount);
    assert.ok(cards.every(({ importance, examples }) => importance === "low" && examples.length === 0));
    assert.ok(lessons.every(({ cards }) => cards.length >= 5 && cards.length <= 10));
    assert.equal(questions.filter(({ kind }) => kind === "reading").length, readingCount);
    assert.ok(questions.filter(({ kind }) => kind === "choice").every(({ options, accepted }) =>
      options?.length === 4 && new Set(options).size === 4 && options.includes(accepted[0])));
    for (const question of questions) {
      const card = cards.find(({ id }) => id === question.cardId);
      assert.ok(card);
      assert.ok(card.pointIds?.includes(question.item));
      assert.ok(batch.records.some(({ kind, id }) => kind === "point" && id === question.item));
      assert.ok(batch.records.some(({ kind, id }) => kind === "exercise" && id === question.id));
      if (question.kind === "reading") {
        assert.deepEqual(question.accepted, [card.reading]);
        assert.ok(!question.prompt.includes(question.accepted[0]));
      }
    }
    if (level === "N2") {
      assert.equal(added.slice(0, 3).flatMap(({ lessons }) => lessons.flatMap(({ cards }) => cards)).length, 40);
      const wheel = cards.find(({ title }) => title === "車輪");
      assert.ok(wheel);
      assert.equal(questions.find(({ cardId }) => cardId === wheel.id)?.kind, "choice");
    }
  }
});
