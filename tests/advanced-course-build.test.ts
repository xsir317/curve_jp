import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { loadAdvancedCourses } from "../src/content/advanced-course.ts";
import { buildAdvancedContent, displayCopySource, writeAdvancedDatabase } from "../tools/build-advanced-courses.ts";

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

test("仅学员显示文字变化时可以沿用旧课时内的题目与判分", () => {
  const { courses: { N2: before } } = buildAdvancedContent();
  const edited = structuredClone(before);
  edited.version = "revised-content-version";
  const lesson = edited.modules[0].lessons[0];
  lesson.cards[0].explanation = "先做准备，再开展正式活动。";
  lesson.questions[0].prompt = "换一种清楚的问法。";
  lesson.questions[0].feedback = "换一种清楚的提示。";
  assert.deepEqual(displayCopySource(before, edited), { copyFrom: before.version });
  lesson.questions[0].accepted = ["不同的正答"];
  assert.throws(() => displayCopySource(before, edited), /教学结构或判分/u);
});

test("选项改写须按原位置保留正答，拒绝会误判旧选项的改写", () => {
  const { courses: { N2: before } } = buildAdvancedContent();
  const edited = structuredClone(before);
  edited.version = "revised-content-version";
  const question = edited.modules[0].lessons.flatMap(({ questions }) => questions).find(({ kind }) => kind === "choice");
  assert.ok(question?.options);
  const oldOptions = question.options;
  question.options = oldOptions.map((_, index) => `新版选项 ${index + 1}`);
  question.accepted = question.accepted.map((answer) => question.options![oldOptions.indexOf(answer)]);
  assert.deepEqual(displayCopySource(before, edited), { copyFrom: before.version, choiceCopy: { [question.id]: oldOptions } });
  const correct = question.accepted;
  question.accepted = question.options.filter((answer) => !correct.includes(answer));
  assert.throws(() => displayCopySource(before, edited), /教学结构或判分/u);
  question.accepted = correct;
  const first = question.options[0];
  question.options[0] = oldOptions[1];
  question.accepted = correct.map((answer) => answer === first ? oldOptions[1] : answer);
  assert.throws(() => displayCopySource(before, edited), /教学结构或判分/u);
});

test("高级课程讲解、题面和反馈不显示审稿编号或题源定位", () => {
  const { courses } = buildAdvancedContent();
  const locator = /\b[gwks]\.n[1-5]\.[\w.-]+|\bN[1-5]-(?:(?:[MXK]\d{2})-)?[GKVQRSL]\d{2}(?:-\d+)?\b|\b20\d{2}\s*年?\s*(?:官方问题集|第[一二]册语法大题|语法\s*\d+[-–－]\d+)|沿用\s*v\d+\.\d+|待复核|本(?:题沿用|批识别沿用|册来源读)/u;
  const cards = Object.values(courses).flatMap(({ modules }) => modules.flatMap(({ lessons }) => lessons.flatMap(({ cards }) => cards)));
  const questions = Object.values(courses).flatMap(({ modules }) => modules.flatMap(({ lessons }) => lessons.flatMap(({ questions }) => questions)));
  const found = [
    ...cards.flatMap(({ id, title, explanation, zhTrap }) => [title, explanation, zhTrap].flatMap((field) =>
      field && locator.test(field) ? [id] : [])),
    ...questions.flatMap(({ id, prompt, feedback }) => [prompt, feedback].flatMap((field) => locator.test(field) ? [id] : [])),
  ];
  assert.deepEqual(found, []);
  const grammar = cards.find(({ id }) => id === "card.n2-m01-g05");
  assert.match(grammar?.explanation ?? "", /在做某事时.*「〜た上で」/u);
});
