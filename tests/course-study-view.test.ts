import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import type { N4StudyState, N4StudyStep } from "../src/domain/n4-study-session.ts";
import { advancedCourseFixture } from "./fixtures/formal-study-courses.ts";

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.endsWith(".module.css")) return { url: "data:text/javascript,export default {};", shortCircuit: true };
    if (specifier === "next/link") return nextResolve("next/link.js", context);
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (!url.endsWith(".tsx")) return nextLoad(url, context);
    const { outputText } = ts.transpileModule(readFileSync(new URL(url), "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});
const { CourseList, courseStepAdvanceLabel, ReviewPanel } = await import("../src/app/course-study-view.tsx");
const { ReportContentIssue } = await import("../src/app/report-content-issue.tsx");
hooks.deregister();

test("用户在报错表单里预览将附带的答案，使用同一个按钮提交", () => {
  const render = (input?: { draft?: string; submitted?: string }) => renderToStaticMarkup(createElement(ReportContentIssue, {
    location: { scope: "N2", sessionId: "session", stepId: "step" }, busy: false, input,
  }));
  const preview = render({ submitted: "ほん", draft: "ほうん" });
  assert.match(preview, /已提交答案<\/dt><dd>ほん/u);
  assert.match(preview, /输入框里的内容<\/dt><dd>ほうん/u);
  assert.equal((preview.match(/type="submit"/gu) ?? []).length, 1);
  assert.doesNotMatch(preview, /type="checkbox"/u);
  assert.doesNotMatch(render(), /输入框里的内容/u);
});

test("正式课与跨级复习的卡片和题目按步骤重建报错表单，同一步作答保留提交状态", () => {
  const view = readFileSync(new URL("../src/app/course-study-view.tsx", import.meta.url), "utf8");
  const reports = view.match(/<ReportContentIssue\b[^>]*>/gu) ?? [];
  assert.equal(reports.length, 2);
  for (const report of reports) assert.match(report, /key=\{step\.id\}/u);
});

test("正式课推进按钮区分下一张卡、练习和课次完成", () => {
  const lesson = advancedCourseFixture("N2").modules[0].lessons[0];
  const card: N4StudyStep = { id: "card", kind: "card", card: lesson.cards[0] };
  const cardBeforePractice = { ...card, startsPractice: true as const };
  const question: N4StudyStep = { id: "reading", kind: "question", question: lesson.questions[0] };

  assert.equal(courseStepAdvanceLabel(card, true), "继续");
  assert.equal(courseStepAdvanceLabel(cardBeforePractice, true), "开始练习");
  assert.equal(courseStepAdvanceLabel(card, false), "完成");
  assert.equal(courseStepAdvanceLabel(question, true), "继续");
  assert.equal(courseStepAdvanceLabel(question, false), "完成");
});

test("统一复习页按服务端状态恢复今日完成，兼容旧响应的本轮完成与延期说明", () => {
  const render = (state: Partial<N4StudyState>, reviewCompleted = false) => renderToStaticMarkup(createElement(ReviewPanel, {
    state: { phase: "done", due: 0, modules: [], ...state }, mixed: true, reviewCompleted,
    heading: { current: null }, disabled: false, submit() {},
  }));
  const delayed = { outstandingDue: 4, lowImportanceDue: 1 };
  const done = render({ ...delayed, reviewCompletedToday: true, extraReviewAvailable: true });
  assert.match(done, /今日复习已完成.*再练一组.*看看日语影视推荐/u);
  assert.doesNotMatch(done, /项到期|低优先|开始复习|本轮复习完成/u);
  assert.doesNotMatch(render({ reviewCompletedToday: true }), /再练一组|开始复习|当前没有待安排/u);
  assert.match(render(delayed), /到期复习.*还有 4 项到期.*含 1 项低优先内容/u);
  assert.match(render(delayed, true), /本轮复习完成.*看看日语影视推荐/u);
  assert.doesNotMatch(render({}), /今日复习已完成/u);
  assert.match(render({ phase: "ready", due: 2 }), /开始复习 · 2 项/u);
});

test("正式课目录区分暂停续学和暂时无法开新课", () => {
  const render = (newStudy: N4StudyState["newStudy"]) => renderToStaticMarkup(createElement(CourseList, {
    state: { phase: "ready", due: 0, newStudy, modules: [{ id: "module", title: "第一单元", lessons: [
      { id: "first", title: "第一课", status: "done" },
      { id: "second", title: "事发瞬间和先后", status: "ready" },
    ] }] }, disabled: false, advanced: false, start: () => {},
  }));
  const paused = render({ continuing: true, nextLessonSize: 0, remaining: 20, timeAvailable: false });
  assert.match(paused, /这节课已暂停，进度已保存。/u);
  assert.match(paused, /<button[^>]* disabled=""[^>]*>继续「事发瞬间和先后」/u);
  assert.doesNotMatch(paused, /明天可以开始新课/u);

  const readyToResume = render({ continuing: true, nextLessonSize: 0, remaining: 20 });
  assert.match(readyToResume, /<button[^>]*>继续「事发瞬间和先后」/u);
  assert.doesNotMatch(readyToResume, / disabled=|这节课已暂停/u);

  const waitingToStart = render({ nextLessonSize: 10, remaining: 20, timeAvailable: false });
  assert.match(waitingToStart, /明天可以开始新课/u);
  assert.match(waitingToStart, /<button[^>]* disabled=""[^>]*>开始「事发瞬间和先后」/u);
});
