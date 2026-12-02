import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import type { LearningPhases, StudyState } from "../src/domain/study.ts";

// Render the actual components under the Node test runner, without loading Next's CSS pipeline.
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.endsWith(".module.css")) {
      return { url: "data:text/javascript,export default {};", shortCircuit: true };
    }
    return nextResolve(specifier === "next/link" ? "next/link.js" : specifier, context);
  },
  load(url, context, nextLoad) {
    if (!url.endsWith(".tsx")) return nextLoad(url, context);
    const { outputText } = ts.transpileModule(readFileSync(new URL(url), "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});
const { LearningProgressOverview } = await import("../src/app/learning-overview.tsx");
const { StudyView } = await import("../src/app/study-view.tsx");
hooks.deregister();

const day = "2026-12-02";
const startingPhase: LearningPhases["kana"] = {
  total: 71, recognitionVerified: 1, listeningVerified: 0, levelReady: false, exitPassed: false, kanaGraduated: false,
};

function progressPage(kana: LearningPhases["kana"], katakana?: LearningPhases["kana"]) {
  return renderToStaticMarkup(createElement(LearningProgressOverview, {
    activity: { today: { date: day, newItems: 0, answers: 0, reviews: 0, intensity: 0 }, days: [] },
    progress: { total: 0, mastered: 0, learning: 0, unlearned: 0, unavailable: 0, percent: 0, nextDue: null, groups: [] },
    phases: { kana, katakana, starter: { eligible: kana.exitPassed, completed: 0, total: 3 } },
    showLearningActivity: false,
  }));
}

function studyPage(kind: "listen" | "exit") {
  const state: StudyState = {
    day, due: 0, newItems: 0, dailyCompleted: false, starterEnabled: true, katakanaEligible: false, exitResult: null,
    lesson: { id: "lesson", mode: kind === "exit" ? "exit" : "daily", position: 1, total: 20, question: { id: "q", kind } },
    progress: { ...startingPhase, recognition: 1, listening: 0, nextDue: null, reviewed: 0, learned: 0 },
  };
  return renderToStaticMarkup(createElement(StudyView, { state, onUpdate() {}, onExit() {} }));
}

test("假名进度在阶段测试开放前只显示学习进度", () => {
  const page = progressPage(startingPhase, startingPhase);
  assert.match(page, /平假名认读已验证/u);
  assert.match(page, /片假名听辨已验证/u);
  assert.doesNotMatch(page, /出口测试|阶段测试|入门验证|待解锁/u);
});

test("阶段测试可参加时出现，随后保留通过状态", () => {
  const ready = { ...startingPhase, recognitionVerified: 71, listeningVerified: 71, levelReady: true };
  assert.match(progressPage(ready, ready), /阶段测试[^<]*可参加/u);
  assert.match(progressPage({ ...ready, levelReady: false, exitPassed: true, kanaGraduated: true }), /阶段测试[^<]*已通过/u);
  assert.match(studyPage("exit"), /<h1>平假名阶段测试<\/h1>/u);
});

test("输入帮助跟随答题提示，答题按钮紧邻输入区", () => {
  const page = studyPage("listen");
  assert.match(page, /键入听到的假名<\/label>.*<summary>小假名怎么输入？<\/summary>.*<input[^>]+id="lesson-answer".*<div class="study-actions">.*不知道.*确认/u);
  assert.doesNotMatch(studyPage("exit"), /小假名怎么输入/u);
});
