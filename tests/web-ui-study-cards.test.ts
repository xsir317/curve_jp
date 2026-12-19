import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { after, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import type { N4StudyStep } from "../src/domain/n4-study-session.ts";
import type { N5StudyStep } from "../src/domain/n5-study.ts";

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

test("题干解析器能提取目标日文主角、语义提示与内嵌日文片段", async () => {
  const { parseQuestionPrompt, segmentInlineJapanese } = await import("../src/web/question-prompt.ts");

  assert.deepEqual(parseQuestionPrompt("「締め切り」的假名读音是什么？\n停止受理报名、投稿等的截止时点"), {
    hero: "締め切り",
    heroKind: "word",
    instruction: "键入假名读音",
    support: "停止受理报名、投稿等的截止时点",
  });

  assert.deepEqual(parseQuestionPrompt("「締め切り」中的「締」读什么？只填写这个字在本词中的假名。\n常见于截止期限"), {
    hero: "締め切り",
    heroKind: "word",
    focusChar: "締",
    instruction: "只填写「締」在本词中的假名读音",
    support: "常见于截止期限",
  });

  assert.deepEqual(parseQuestionPrompt("「しめきり」是什么意思？"), {
    hero: "しめきり",
    heroKind: "word",
    instruction: "选择对应的意思",
  });

  assert.deepEqual(parseQuestionPrompt("根据译文，用本课词汇补全句子。\n报名的截止日期是本周五。\n応募の＿＿は今週の金曜日です。"), {
    hero: "応募の＿＿は今週の金曜日です。",
    heroKind: "sentence",
    instruction: "根据译文，用本课词汇补全句子",
    support: "报名的截止日期是本周五。",
  });

  const segments = segmentInlineJapanese("口语里「と言う」的「言う」可发成「ゆう」。");
  assert.deepEqual(segments, [
    { text: "口语里「", ja: false },
    { text: "と言う", ja: true },
    { text: "」的「", ja: false },
    { text: "言う", ja: true },
    { text: "」可发成「", ja: false },
    { text: "ゆう", ja: true },
    { text: "」。", ja: false },
  ]);
});

test("正式课教学卡按五级层次排版，把掌握设置与报错移至卡片外部底端", async () => {
  const { CourseStepSection } = await import("../src/app/course-study-view.tsx");
  const cardStep: N4StudyStep = {
    id: "step-card",
    kind: "card",
    canDeclareMastered: true,
    startsPractice: true,
    card: {
      id: "card-1",
      kind: "vocabulary",
      title: "締め切り",
      reading: "しめきり",
      importance: "high",
      explanation: "停止受理报名、投稿等的截止时点。",
      zhTrap: "中文常说“截止日期”，日语用动词「締め切る」的名词形。",
      examples: [{
        text: "応募の締め切りは今週の金曜日です。",
        reading: "おうぼのしめきりはこんしゅうのきんようです。",
        meaning: "报名的截止日期是本周五。",
      }],
    },
  };
  const html = renderToStaticMarkup(createElement(CourseStepSection, {
    level: "N2",
    session: { id: "s1", mode: "lesson", title: "准备与手续", cursor: 0, total: 10, step: cardStep },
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

  assert.match(html, /class="card-headword"[^>]*lang="ja"[^>]*>締め切り/u);
  assert.match(html, /class="card-reading"[^>]*lang="ja"[^>]*>しめきり/u);
  assert.match(html, /class="zh-trap-callout"[\s\S]*中日词义提醒/u);
  assert.match(html, /<section class="panel stack"[\s\S]*开始练习(?:<span class="shortcut-hint"[^>]*>Enter<\/span>)?<\/button><\/section>\s*<div class="study-card-footer">[\s\S]*<details[^>]*><summary>掌握设置<\/summary>[\s\S]*<summary>报告内容问题<\/summary>/u);
  const mainCard = html.match(/<section class="panel stack">([\s\S]*?)<\/section>/u)?.[1] ?? "";
  assert.ok(mainCard.length > 0);
  assert.doesNotMatch(mainCard, /已完全掌握/u);
  assert.doesNotMatch(mainCard, /报告内容问题/u);
});

test("正式课汉字卡放大目标汉字，练习题突出日文主角并在答完后保留原题与作答", async () => {
  const { CourseStepSection } = await import("../src/app/course-study-view.tsx");
  const kanjiStep: N4StudyStep = {
    id: "step-kanji",
    kind: "card",
    card: {
      id: "kanji-1",
      kind: "kanji",
      title: "締",
      reading: "し（める）",
      explanation: "收紧、结束。",
      examples: [{ text: "締め切り", reading: "しめきり", meaning: "截止" }],
    },
  };
  const kanjiHtml = renderToStaticMarkup(createElement(CourseStepSection, {
    level: "N2",
    session: { id: "s1", mode: "lesson", title: "准备与手续", cursor: 1, total: 10, step: kanjiStep },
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
  assert.match(kanjiHtml, /card-headword-kanji[^>]*lang="ja"[^>]*>締/u);

  const readingQuestion: N4StudyStep = {
    id: "step-q",
    kind: "question",
    question: {
      id: "q1",
      kind: "reading",
      prompt: "「締め切り」的假名读音是什么？\n停止受理报名、投稿等的截止时点",
    },
  };
  const askingHtml = renderToStaticMarkup(createElement(CourseStepSection, {
    level: "N2",
    session: { id: "s1", mode: "lesson", title: "准备与手续", cursor: 2, total: 10, step: readingQuestion },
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
  assert.match(askingHtml, /class="question-hero"[^>]*lang="ja"[^>]*>締め切り/u);
  assert.match(askingHtml, /class="question-support"[^>]*>停止受理报名、投稿等的截止时点/u);
  assert.doesNotMatch(askingHtml, /<h2[^>]*>练习<\/h2>/u);

  const answeredStep: N4StudyStep = {
    ...readingQuestion,
    feedback: { correct: true, message: "答对了。", accepted: ["しめきり"] },
  };
  const answeredHtml = renderToStaticMarkup(createElement(CourseStepSection, {
    level: "N2",
    session: { id: "s1", mode: "lesson", title: "准备与手续", cursor: 2, total: 10, step: answeredStep },
    textOnly: true,
    disabled: false,
    busy: false,
    submittedAnswer: "しめきり",
    activeAudio: { current: null },
    headingRef: { current: null },
    onAnswer() {},
    onDraft() {},
    onReveal() {},
    onNext() {},
    onDeclare() {},
  }));
  assert.match(answeredHtml, /class="question-hero"[^>]*lang="ja"[^>]*>締め切り/u);
  assert.match(answeredHtml, /你的作答[\s\S]*しめきり/u);
  assert.match(answeredHtml, /class="study-actions"[\s\S]*继续(?:<span class="shortcut-hint"[^>]*>Enter<\/span>)?<\/button>/u);
});

test("N5 日课和起步课复习在答完后保留原题对照，N5 掌握设置和报错位于卡外", async () => {
  const { N5StepSection } = await import("../src/app/regular/study/view.tsx");
  const { StarterReviewFeedbackPanel } = await import("../src/app/starter-review-view.tsx");

  const n5Step: N5StudyStep = {
    id: "n5-q",
    kind: "review",
    title: "勉強",
    canDeclareMastered: true,
    question: { id: "q-n5", kind: "input", prompt: "写出「勉強」的假名读音。" },
    feedback: { correct: true, message: "答对了。", answer: "べんきょう" },
  };
  const n5Html = renderToStaticMarkup(createElement(N5StepSection, {
    sessionId: "n5-s",
    step: n5Step,
    busy: false,
    disabled: false,
    submittedAnswer: "べんきょう",
    headingRef: { current: null },
    onAnswer() {},
    onDraft() {},
    onReveal() {},
    onNext() {},
    onDeclare() {},
  }));
  assert.match(n5Html, /class="question-hero"[^>]*lang="ja"[^>]*>勉強/u);
  assert.match(n5Html, /你的作答[\s\S]*べんきょう/u);
  assert.match(n5Html, /<div class="study-card-footer">[\s\S]*<summary>掌握设置<\/summary>[\s\S]*<summary>报告内容问题<\/summary>/u);

  const reviewFeedbackHtml = renderToStaticMarkup(createElement(StarterReviewFeedbackPanel, {
    headingRef: { current: null },
    question: { id: "sr-1", kind: "read", prompt: "図書館", hint: "看书借书的地方" },
    submittedAnswer: "としょかん",
    feedback: { wordId: "w.1", correct: true, text: "図書館", reading: "としょかん", meaning: "图书馆", nextDue: null },
    continueLabel: "下一题",
    onProceed() {},
    onDeclared() {},
  }));
  assert.match(reviewFeedbackHtml, /lang="ja"[^>]*>図書館/u);
  assert.match(reviewFeedbackHtml, /你的作答[\s\S]*としょかん/u);
});

test("样式保证卡片内吸底区底色融合、输入帮助降权和中日词义提醒独立呈现", () => {
  const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");
  assert.match(css, /\.panel\s+\.study-actions[\s\S]*background:\s*var\(--surface\)/u);
  assert.match(css, /\.zh-trap-callout/u);
  assert.match(css, /\.study-card-footer/u);
  assert.match(css, /\.answer-prompt-row/u);
});

test("产出练习区分本课和混合复习，未命中时不评判其他表达", async () => {
  const { CourseStepSection } = await import("../src/app/course-study-view.tsx");
  const { N5StepSection } = await import("../src/app/regular/study/view.tsx");
  const { StarterReviewFeedbackPanel } = await import("../src/app/starter-review-view.tsx");
  const props = { busy: false, disabled: false, headingRef: { current: null }, activeAudio: { current: null },
    onAnswer() {}, onDraft() {}, onReveal() {}, onNext() {}, onDeclare() {} };
  const question = { id: "q", prompt: "刚过去的一年", consonantHint: "kynn", targetExpression: true as const };
  const formal = (mode: "lesson" | "review", feedback?: { correct: boolean; message: string; accepted?: string[] }) =>
    renderToStaticMarkup(createElement(CourseStepSection, { ...props, textOnly: true,
      level: mode === "review" ? "review" : "N3", submittedAnswer: "昨年",
      session: { id: "s", mode, title: "时间", cursor: 1, total: 2, step: { id: "q", kind: "question",
        question: { ...question, kind: "text" }, feedback } } }));
  assert.match(formal("lesson"), /请用本课所学的词汇或语法作答/u);
  assert.match(formal("review"), /请回忆本题要复习的词汇或语法/u);
  const retry = formal("review", { correct: false, message: "再试一次。" });
  assert.match(retry, /与本题目标表达不一致/u);
  assert.match(retry, /查看参考答案/u);
  assert.match(retry, /<input[^>]*placeholder="kynn"/u);
  assert.doesNotMatch(retry, /value="kynn"/u);
  assert.doesNotMatch(retry, /去年|feedback-incorrect/u);
  const reveal = formal("lesson", { correct: false, message: "日常用语", accepted: ["去年"] });
  assert.match(reveal, /昨年.*日常用语.*本题目标.*去年/su);
  assert.doesNotMatch(reveal, /再试一次/u);
  assert.doesNotMatch(formal("lesson", { correct: true, message: "答对了。" }), /不一致|请用本课/u);
  const n5 = renderToStaticMarkup(createElement(N5StepSection, { ...props, sessionId: "s",
    step: { id: "q", kind: "practice", title: "表达练习", question: { ...question, kind: "input" },
      feedback: { correct: false, message: "再试一次。" } } }));
  assert.match(n5, /placeholder="kynn"/u);
  assert.match(n5, /请用本课.*与本题目标表达不一致/su);
  const starter = renderToStaticMarkup(createElement(StarterReviewFeedbackPanel, {
    headingRef: props.headingRef, question: { id: "q", kind: "produce", prompt: "去年" },
    submittedAnswer: "昨年", feedback: { wordId: "w.1", correct: false, text: "去年", reading: "きょねん", meaning: "去年", nextDue: null },
    continueLabel: "下一题", onProceed() {}, onDeclared() {},
  }));
  assert.match(starter, /其他说法也可能成立/u);
  assert.doesNotMatch(starter, /这次没有答对/u);
});

test("起步复习保留罗马字原文，判对说明突出实际读音并纠正预览", async () => {
  const { StarterReviewFeedbackPanel } = await import("../src/app/starter-review-view.tsx");
  const page = renderToStaticMarkup(createElement(StarterReviewFeedbackPanel, {
    headingRef: { current: null }, question: { id: "sr-n", kind: "read", prompt: "万一", hint: "" },
    submittedAnswer: "mannichi",
    feedback: { correct: true, text: "万一", reading: "まんいち", meaning: "万一", nextDue: null },
    continueLabel: "下一题", onProceed() {}, onDeclared() {},
  }));
  assert.match(page, /mannichi.*本题按「まんいち」判对.*原预览.*man&#x27;ichi/u);
  assert.doesNotMatch(page, /まんにち|答对了/u);
});
