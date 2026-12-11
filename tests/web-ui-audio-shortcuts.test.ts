import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { after, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import type { N4StudyStep } from "../src/domain/n4-study-session.ts";

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.endsWith(".module.css")) return { url: "data:text/javascript,export default new Proxy({}, { get: (_, k) => String(k) });", shortCircuit: true };
    if (specifier === "next/link" || specifier === "next/navigation") return nextResolve(`${specifier}.js`, context);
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
after(() => hooks.deregister());

test("桌面端快捷键解析器支持 Enter 推进、1-4 选择、R 重播并正确忽略输入态与修饰键", async () => {
  const { resolveStudyShortcut } = await import("../src/web/study-shortcuts.ts");
  const baseEvent = {
    key: "Enter",
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    repeat: false,
    isComposing: false,
    keyCode: 13,
    target: { tagName: "H2", isContentEditable: false },
  };

  assert.deepEqual(
    resolveStudyShortcut(baseEvent, { canAdvance: true, optionCount: 0, canReplayAudio: false }),
    { type: "advance" },
  );
  assert.equal(
    resolveStudyShortcut({ ...baseEvent, target: { tagName: "BUTTON", isContentEditable: false } }, { canAdvance: true, optionCount: 0, canReplayAudio: false }),
    null,
  );
  assert.equal(
    resolveStudyShortcut({ ...baseEvent, target: { tagName: "SUMMARY", isContentEditable: false } }, { canAdvance: true, optionCount: 0, canReplayAudio: false }),
    null,
  );
  assert.equal(
    resolveStudyShortcut({ ...baseEvent, target: { tagName: "INPUT", isContentEditable: false } }, { canAdvance: true, optionCount: 4, canReplayAudio: true }),
    null,
  );
  assert.equal(
    resolveStudyShortcut({ ...baseEvent, repeat: true }, { canAdvance: true, optionCount: 0, canReplayAudio: false }),
    null,
  );
  assert.equal(
    resolveStudyShortcut({ ...baseEvent, isComposing: true }, { canAdvance: true, optionCount: 0, canReplayAudio: false }),
    null,
  );

  assert.deepEqual(
    resolveStudyShortcut({ ...baseEvent, key: "2" }, { canAdvance: false, optionCount: 4, canReplayAudio: false }),
    { type: "choice", index: 1 },
  );
  assert.equal(
    resolveStudyShortcut({ ...baseEvent, key: "5" }, { canAdvance: false, optionCount: 4, canReplayAudio: false }),
    null,
  );
  assert.equal(
    resolveStudyShortcut({ ...baseEvent, key: "1", ctrlKey: true }, { canAdvance: false, optionCount: 4, canReplayAudio: false }),
    null,
  );

  assert.deepEqual(
    resolveStudyShortcut({ ...baseEvent, key: "r" }, { canAdvance: false, optionCount: 0, canReplayAudio: true }),
    { type: "replay" },
  );
  assert.deepEqual(
    resolveStudyShortcut({ ...baseEvent, key: "R" }, { canAdvance: false, optionCount: 0, canReplayAudio: true }),
    { type: "replay" },
  );
  assert.equal(
    resolveStudyShortcut({ ...baseEvent, key: "r", target: { tagName: "TEXTAREA", isContentEditable: false } }, { canAdvance: false, optionCount: 0, canReplayAudio: true }),
    null,
  );
});

test("只在桌面可编辑的答题框上移入键盘焦点", async () => {
  const { focusDesktopStudyAnswer } = await import("../src/web/study-shortcuts.ts");
  let focused = 0;
  const field = { disabled: false, isConnected: true, readOnly: false, focus: () => { focused++; } };

  assert.equal(focusDesktopStudyAnswer(field, false), false);
  assert.equal(focusDesktopStudyAnswer({ ...field, readOnly: true }, true), false);
  assert.equal(focusDesktopStudyAnswer({ ...field, disabled: true }, true), false);
  assert.equal(focusDesktopStudyAnswer({ ...field, isConnected: false }, true), false);
  assert.equal(focused, 0);
  assert.equal(focusDesktopStudyAnswer(field, true), true);
  assert.equal(focused, 1);
});

test("AudioControls 包含图标、播放状态属性与可选桌面快捷键提示", async () => {
  const { AudioControls } = await import("../src/app/exercise-controls.tsx");
  const html = renderToStaticMarkup(createElement(AudioControls, {
    src: "/audio/test.mp3",
    label: "播放读音",
    shortcutHint: "R",
  }));
  assert.match(html, /class="audio-icon"[^>]*aria-hidden="true"/u);
  assert.match(html, /aria-pressed="false"[\s\S]*播放读音/u);
  assert.match(html, /class="shortcut-hint"[^>]*aria-hidden="true"[^>]*>R<\/span>/u);
  assert.match(html, /aria-label="慢速播放读音"[\s\S]*慢速/u);
});

test("N5 例句和固定听力统一使用自定义 AudioControls，不再混用原生 audio controls", () => {
  const n5View = readFileSync(new URL("../src/app/regular/study/view.tsx", import.meta.url), "utf8");
  const listeningView = readFileSync(new URL("../src/app/regular/listening/view.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(n5View, /<audio\s+controls/u);
  assert.doesNotMatch(listeningView, /<audio\s+controls/u);
  assert.match(listeningView, /AudioControls/u);
});

test("正式课教学卡和选择题渲染仅桌面端可见的快捷键小字提示", async () => {
  const { CourseStepSection } = await import("../src/app/course-study-view.tsx");
  const choiceStep: N4StudyStep = {
    id: "step-choice",
    kind: "question",
    question: {
      id: "q-choice",
      kind: "choice",
      prompt: "「しめきり」是什么意思？",
      options: ["截止期限", "提前通知", "报名方式", "办理手续"],
    },
  };
  const html = renderToStaticMarkup(createElement(CourseStepSection, {
    level: "N2",
    session: { id: "s1", mode: "lesson", title: "准备与手续", cursor: 0, total: 5, step: choiceStep },
    textOnly: true,
    disabled: false,
    busy: false,
    activeAudio: { current: null },
    headingRef: { current: null },
    onAnswer() {},
    onDraft() {},
    onReveal() {},
    onNext() {},
    onDeclare() {},
  }));
  assert.match(html, /class="shortcut-hint"[^>]*aria-hidden="true"[^>]*>1<\/span>/u);
  assert.match(html, /class="shortcut-hint"[^>]*aria-hidden="true"[^>]*>4<\/span>/u);

  const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");
  assert.match(css, /\.shortcut-hint\s*\{[\s\S]*display:\s*none/u);
  assert.match(css, /@media\s*\(hover:\s*hover\)\s*and\s*\(pointer:\s*fine\)[\s\S]*\.shortcut-hint/u);
});
