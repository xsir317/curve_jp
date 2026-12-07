import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { readAdvancedCourseContent } from "../src/content/advanced-course.ts";
import { isAdvancedElectiveCard } from "../src/domain/formal-study.ts";
import { buildCompleteAdvancedElectives } from "../tools/build-complete-advanced-electives.ts";
import { writeAdvancedDatabase } from "../tools/build-advanced-courses.ts";

test("全量增补逐条对账、保留旧课并分开投放核心和选修", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "curve-complete-electives-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const baseline = join(directory, "r18.sqlite");
  writeFileSync(baseline, gunzipSync(readFileSync("content-archive/advanced/advanced-reviewed-r18.sqlite.gz")));
  const before = readAdvancedCourseContent(baseline).courses;
  const { batch, audit } = buildCompleteAdvancedElectives(baseline);
  assert.equal(Object.values(audit).reduce((sum, entry) => sum + entry.sourceRows, 0), 3591);
  const output = join(directory, "r19.sqlite");
  assert.equal(writeAdvancedDatabase(output, batch), batch.records.length);
  assert.equal(writeAdvancedDatabase(output, batch), 0);
  const after = readAdvancedCourseContent(output).courses;
  const allCards = new Set<string>();
  for (const level of ["N2", "N1"] as const) {
    const modules = after[level].content.modules;
    const oldModules = before[level].content.modules;
    assert.deepEqual(modules.slice(0, oldModules.length), oldModules);
    assert.deepEqual(after[level].choiceCopy, before[level].choiceCopy);
    const lessons = modules.slice(oldModules.length).flatMap((module) => module.lessons);
    const cards = lessons.flatMap((lesson) => lesson.cards);
    assert.equal(cards.length, audit[level].core + audit[level].elective);
    assert.equal(cards.length + audit[level].reuse + audit[level].excluded, audit[level].sourceRows);
    assert.equal(cards.filter(isAdvancedElectiveCard).length, audit[level].elective);
    assert.ok(audit[level].core > 0 && audit[level].elective > 0);
    for (const lesson of lessons) {
      assert.ok(lesson.cards.length <= 10);
      assert.equal(lesson.questions.length, lesson.cards.length);
      for (const card of lesson.cards) {
        assert.ok(!allCards.has(card.id));
        assert.doesNotMatch(card.explanation, /\]\(|待外审|沿用同组练习/u);
        allCards.add(card.id);
      }
    }
    const questions = lessons.flatMap((lesson) => lesson.questions);
    for (const question of questions.filter(({ kind }) => kind === "choice")) {
      assert.equal(new Set(question.options).size, 4);
      assert.ok(question.options?.includes(question.accepted[0]));
      assert.ok(question.options?.every((option) => !/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(option)));
    }
    if (level === "N1") {
      assert.equal(questions.find(({ id }) => id === "q.openjlpt.0180e8874e")?.kind, "choice");
      const sheep = questions.find(({ id }) => id === "q.openjlpt.096c8b698e");
      assert.equal(sheep?.kind, "reading");
      assert.deepEqual(sheep?.accepted, ["ひつじ"]);
      assert.match(sheep?.prompt ?? "", /未年/u);
      assert.doesNotMatch(sheep?.prompt ?? "", /ひつじ/u);
    }
  }
});
