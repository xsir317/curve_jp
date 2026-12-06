import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { openDatabase } from "../src/server/database.ts";
import { CourseStudyService } from "../src/server/formal-lesson-study.ts";
import { advancedCourseFixture } from "./fixtures/formal-study-courses.ts";

test("旧版保存的全文重组和普通读音返回不同的输入方式", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  const level = "N2";
  const user = "fragment-order-test";
  const course = advancedCourseFixture(level);
  const lesson = course.modules[0].lessons[0];
  const [reading] = lesson.questions;
  lesson.questions.push({ ...reading, id: "fragment-order", kind: "text", dimension: "接续", answerMode: "japanese",
    prompt: "按顺序输入 A–D", accepted: ["D→B→A→C", "DBAC", "dbac"], feedback: "请看完整的句子。" });
  const service = new CourseStudyService(database, level, course);
  let current = service.start(user, lesson.id).session;
  assert.ok(current?.step.kind === "card");
  current = service.next(user, { sessionId: current.id, stepId: current.step.id }).session;
  assert.ok(current?.step.kind === "question");
  assert.equal(current.step.question.inputFormat, undefined);
  const read = { sessionId: current.id, stepId: current.step.id, attemptId: "reading", answer: reading.accepted[0], elapsedMs: 200 };
  service.answer(user, read);
  current = service.next(user, read).session;
  assert.ok(current?.step.kind === "question");
  assert.equal(current.step.question.inputFormat, "letter-order");
  assert.equal(Object.hasOwn(current.step.question, "accepted"), false);
  assert.deepEqual(new CourseStudyService(database, level, course).view(user).session, current);
  const answer = service.answer(user, { sessionId: current.id, stepId: current.step.id, attemptId: "ordering", answer: "DBAC", elapsedMs: 200 });
  assert.ok(answer.session?.step.kind === "question" && answer.session.step.feedback?.correct);
});

test("字母排序的输入框不渲染罗马字转假名预览和小假名指南", async (context) => {
  const hooks = registerHooks({
    load(url, options, nextLoad) {
      if (!url.endsWith(".tsx")) return nextLoad(url, options);
      const { outputText } = ts.transpileModule(readFileSync(new URL(url), "utf8"), {
        compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext },
      });
      return { format: "module", source: outputText, shortCircuit: true };
    },
  });
  context.after(() => hooks.deregister());
  const { AnswerForm } = await import("../src/app/exercise-controls.tsx");
  const props = { instruction: "请按顺序输入片段字母", busy: false, onAnswer: () => undefined };
  const ordering = renderToStaticMarkup(createElement(AnswerForm, { ...props, inputFormat: "letter-order" }));
  assert.match(ordering, /<input[^>]+lang="en"/u);
  assert.doesNotMatch(ordering, /input-preview|小假名怎么输入/u);
  const reading = renderToStaticMarkup(createElement(AnswerForm, { ...props, instruction: "请用假名作答" }));
  assert.match(reading, /<input[^>]+lang="ja"/u);
  assert.match(reading, /input-preview/u);
  assert.match(reading, /小假名怎么输入/u);
});
