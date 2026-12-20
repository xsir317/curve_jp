import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { loadContent } from "../src/content/load.ts";
import { buildKanaChart } from "../src/domain/kana-chart.ts";
import type { LearningStartingLevel } from "../src/domain/learning-start.ts";
import type { FormalStudyProgress, LearningPhases, Profile, Question, StudyState } from "../src/domain/study.ts";

// Render the actual components under the Node test runner, without loading Next's CSS pipeline.
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.endsWith(".module.css")) {
      return { url: "data:text/javascript,export default {};", shortCircuit: true };
    }
    if (specifier === "next/link" || specifier === "next/navigation") {
      return nextResolve(`${specifier}.js`, context);
    }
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
const { LearningNav, ProfileForm, Progress, Today } = await import("../src/app/learning-app.tsx");
const { QuestionBody, StudyView } = await import("../src/app/study-view.tsx");
const { KanaChart } = await import("../src/app/kana/kana-chart.tsx");
const { default: MediaRecommendationsPage } = await import("../src/app/media/page.tsx");
hooks.deregister();

const day = "2026-12-02";
const startingPhase: LearningPhases["kana"] = {
  total: 71, recognitionVerified: 1, listeningVerified: 0, levelReady: false, exitPassed: false, kanaGraduated: false,
};

function progressPage(kana: LearningPhases["kana"], katakana?: LearningPhases["kana"], formalStudy?: FormalStudyProgress,
  startingLevel?: LearningStartingLevel, starterCompleted = 0) {
  const counts = { total: 0, mastered: 0, learning: 0, unlearned: 0, unavailable: 0 };
  return renderToStaticMarkup(createElement(Progress, {
    result: {
      activity: { today: { date: day, newItems: 0, answers: 0, reviews: 0, intensity: 0 }, days: [] },
      n5: { ...counts, percent: 0, nextDue: null, groups: [
        { ...counts, id: "hiragana", label: "平假名明细", dimensions: [], items: [] },
        { ...counts, id: "katakana", label: "片假名明细", dimensions: [], items: [] },
        { ...counts, total: 1, unavailable: 1, id: "words", label: "N5 词汇", dimensions: [],
          items: [{ id: "word:ありがとう", label: "ありがとう", state: "unavailable" }] },
        { ...counts, total: 1, unavailable: 1, id: "grammar", label: "N5 语法", dimensions: [],
          items: [{ id: "g.n5.mae-ni", label: "〜前に", state: "unavailable" }] },
        { ...counts, total: 1, unlearned: 1, id: "kanji", label: "N5 汉字读音", dimensions: [],
          items: [{ id: "kanji:n5:先", label: "先", state: "unlearned" }] },
      ] },
      phases: { kana, katakana, starter: { eligible: kana.exitPassed, completed: starterCompleted, total: 3 } },
      formalStudy,
      formalStudyLevel: startingLevel === "beginner" ? undefined : startingLevel,
    },
    showLearningActivity: false,
  }));
}

test("进度页展示正式课程强弱差异和接触真实日语的入口", () => {
  const page = progressPage(startingPhase, undefined, {
    dimensions: [{ dimension: "读音", assessed: 2, mastered: 2 }, { dimension: "产出", assessed: 2, mastered: 0 }],
    comparison: { strength: "读音", weakness: "产出", comparable: 2, fewer: 2 },
  });
  assert.match(page, /正式课程能力/u);
  assert.match(page, /产出比读音少掌握 2 项/u);
  assert.match(page, /接触真实日语内容/u);
  assert.match(page, /<a[^>]+href="\/media"[^>]*>看看日语影视推荐<\/a>/u);
});

test("改选 N3 后显示 N3 能力，先前的起步课完成记录不再出现在进度页", () => {
  const priorKana = { ...startingPhase, exitPassed: true, kanaGraduated: true };
  const saved = { dimensions: [{ dimension: "知义" as const, assessed: 3, mastered: 1 }] };
  const page = progressPage(priorKana, undefined, saved, "N3", 2);
  assert.match(page, /N3 课程能力.*已掌握 \/ 已评估.*知义.*1 \/ 3/u);
  assert.doesNotMatch(page, /起步课|起步手册|回放对比/u);
  assert.match(progressPage(priorKana, undefined, undefined, "beginner", 2), /起步课.*2 \/ 3 课/u);
});

function studyState(overrides: Partial<StudyState> = {}): StudyState {
  return {
    day, due: 0, newItems: 0, dailyCompleted: false, starterEnabled: true, katakanaEligible: false, exitResult: null,
    lesson: null,
    progress: { ...startingPhase, recognition: 1, listening: 0, nextDue: null, reviewed: 0, learned: 0 },
    ...overrides,
  };
}

function studyPage(kind: Question["kind"], details: Partial<Question> = {}, katakana = false) {
  const state = studyState({
    lesson: { id: "lesson", mode: kind === "exit" ? "exit" : "daily", position: 1, total: 20, question: { id: "q", kind, ...details } },
  });
  return renderToStaticMarkup(createElement(StudyView, { state, katakana, onUpdate() {}, onExit() {} }));
}

test("网页品牌链接显示客户端图标和可读的站名", () => {
  const page = renderToStaticMarkup(createElement(MediaRecommendationsPage));
  const brand = page.match(/<a[^>]*aria-label="Curve 首页"[^>]*>.*?<\/a>/u)?.[0] ?? "";
  assert.match(brand, /<img\b[^>]*src="\/icon\.png"/u);
  assert.match(brand, /<img\b[^>]*alt=""/u);
  assert.match(brand, />Curve</u);
});

test("假名进度在阶段测试开放前只显示学习进度", () => {
  const page = progressPage(startingPhase, startingPhase);
  assert.match(page, /平假名认读已验证/u);
  assert.match(page, /片假名听辨已验证/u);
  assert.doesNotMatch(page, /出口测试|阶段测试|入门验证|待解锁/u);
});

test("从 N4 到 N1 直接开始时进度页展示正式课程能力和五十音图，跳过 N5 分类评估", () => {
  for (const level of ["N4", "N3", "N2", "N1"] as const) {
    const saved = { dimensions: [{ dimension: "知义" as const, assessed: 3, mastered: 1 }] };
    const page = progressPage(startingPhase, startingPhase, saved, level);
    assert.doesNotMatch(page, /假名入门|平假名认读|片假名听辨|平假名明细|片假名明细|完成平假名学习后开放|N5 词汇|N5 语法|N5 汉字读音|待开放评估/u);
    assert.match(page, new RegExp(`${level} 课程能力.*已掌握 / 已评估.*知义.*1 / 3`, "u"));
    assert.match(page, /工具与速查<\/h2>.*<a[^>]+href="\/kana"[^>]*>.*五十音图/u);
    const fresh = progressPage(startingPhase, startingPhase, undefined, level);
    assert.match(fresh, new RegExp(`${level} 课程能力.*完成正式课程练习后`, "u"));
    assert.doesNotMatch(fresh, /N5 词汇|待开放评估/u);
  }
  const n5 = progressPage(startingPhase, startingPhase, undefined, "N5");
  assert.match(n5, /N5 课程能力.*N5 词汇.*N5 语法.*N5 汉字读音/u);
  assert.doesNotMatch(n5, /起步课|平假名认读|片假名听辨/u);
  for (const level of ["beginner", undefined] as const) {
    const lowerLevel = progressPage(startingPhase, startingPhase, undefined, level);
    assert.match(lowerLevel, /平假名认读.*片假名听辨.*平假名明细.*片假名明细/u);
    assert.match(lowerLevel, /N5 词汇.*待开放评估.*N5 语法.*N5 汉字读音/u);
    assert.match(lowerLevel, /按内容查看<\/h2>.*<a[^>]+href="\/kana"[^>]*>.*五十音图/u);
  }
});

test("桌面和手机学习导航从进度切换到影视推荐", () => {
  for (const placement of ["desktop", "mobile"] as const) {
    const page = renderToStaticMarkup(createElement(LearningNav, { placement, screen: "progress" }));
    assert.match(page, /<a(?=[^>]*aria-current="page")(?=[^>]*href="\/progress")[^>]*>进度<\/a>/u);
    assert.match(page, /<a[^>]*href="\/media"[^>]*>影视推荐<\/a>/u);
    assert.doesNotMatch(page, /五十音图|href="\/kana"/u);
  }
});

test("阶段测试可参加时出现，随后保留通过状态", () => {
  const ready = { ...startingPhase, recognitionVerified: 71, listeningVerified: 71, levelReady: true };
  assert.match(progressPage(ready, ready), /阶段测试[^<]*可参加/u);
  assert.match(progressPage({ ...ready, levelReady: false, exitPassed: true, kanaGraduated: true }), /阶段测试[^<]*已通过/u);
  assert.match(studyPage("exit"), /<h1>平假名阶段测试<\/h1>/u);
});

test("阶段测试可参加时，今日页直接提示测试安排", () => {
  const state = studyState();
  const { total } = state.progress;
  const progress = { ...state.progress, levelReady: true, recognitionVerified: total, listeningVerified: total };
  const page = renderToStaticMarkup(createElement(Today, {
    study: { ...state, progress },
    minutes: 10,
    busy: false,
    onStart() {},
  }));
  assert.match(page, /<button[^>]*>平假名阶段测试<\/button>.*20 题中答对至少 18 题即可通过/u);
  assert.doesNotMatch(page, /今天暂时没有要练的字/u);
});

test("假名预算用完后保留开考，额外复习由学员选择", () => {
  const budget = { kanaBudget: { remainingSeconds: 0, exhausted: true, extraReviewAvailable: true } };
  const state = studyState({ ...budget, due: 4, dailyCompleted: true });
  const progress = { ...state.progress, levelReady: true };
  const page = renderToStaticMarkup(createElement(Today, {
    study: { ...state, progress }, minutes: 10, busy: false, onStart() {},
  }));
  assert.match(page, /今天练到这里/u);
  assert.match(page, /<button[^>]*class="[^"]*primary[^"]*"[^>]*>平假名阶段测试<\/button>/u);
  assert.match(page, /<button[^>]*>再练一组<\/button>/u);
  assert.doesNotMatch(page, /<button[^>]*>开始复习<\/button>/u);

  const activeExam = renderToStaticMarkup(createElement(Today, {
    study: { ...state, progress, lesson: { id: "exam", mode: "exit", total: 20, position: 10, question: { id: "q", kind: "exit" } } },
    minutes: 10, busy: false, onStart() {},
  }));
  assert.match(activeExam, /<button[^>]*>继续阶段测试<\/button>/u);
  assert.doesNotMatch(activeExam, /今天练到这里|再练一组/u);
});

test("用完预算仍可完成阶段测试，通过后可选择休息或去开始起步课", () => {
  const budget = { kanaBudget: { remainingSeconds: 0, exhausted: true, extraReviewAvailable: false } };
  const lesson = { id: "exam", mode: "exit" as const, total: 20, position: 20 };
  const showExam = (state: StudyState) => renderToStaticMarkup(createElement(StudyView, { state, onUpdate() {}, onExit() {} }));
  const question = { id: "q", kind: "exit" as const, prompt: "にん" };
  const active = showExam(studyState({ ...budget, lesson: { ...lesson, question } }));
  assert.match(active, /平假名阶段测试.*20 \/ 20.*确认/u);
  assert.doesNotMatch(active, /今天先到这里|去开始第 1 课/u);

  const passed = studyState({ ...budget, lesson: { ...lesson, question: null },
    exitResult: { correct: 18, total: 20, averageMs: 5000, passed: true } });
  const summary = showExam(passed);
  assert.match(summary, /已通过阶段测试.*<button[^>]*class="[^"]*primary[^"]*"[^>]*>今天先到这里<\/button>.*<a[^>]*href="\/starter"[^>]*>去开始第 1 课<\/a>/u);

  const today = renderToStaticMarkup(createElement(Today, {
    study: { ...passed, progress: { ...passed.progress, exitPassed: true, kanaGraduated: true } },
    minutes: 10, busy: false, onStart() {},
  }));
  assert.match(today, /今天练到这里.*<a class="button full" href="\/starter">进入起步期<\/a>/u);
});

test("平假名毕业后直接进入起步期，完成课程后才在今日显示起步课复习", () => {
  const state = studyState();
  const graduated = { ...state.progress, exitPassed: true, kanaGraduated: true };
  function page(starterReviewEnabled?: boolean) {
    const study = { ...state, progress: graduated, starterReviewEnabled };
    return renderToStaticMarkup(createElement(Today, { study, minutes: 10, busy: false, onStart() {} }));
  }

  const justPassed = page(false);
  assert.match(justPassed, /平假名入门已完成/u);
  assert.match(justPassed, /href="\/starter"[^>]*>进入起步期/u);
  assert.doesNotMatch(justPassed, /待复习|可新学|平假名复习|href="\/starter\/review"/u);
  assert.doesNotMatch(page(), /href="\/starter\/review"/u);
  assert.match(page(true), /href="\/starter\/review"[^>]*>起步课复习/u);
});

test("输入帮助跟随答题提示，答题按钮紧邻输入区", () => {
  const page = studyPage("listen");
  assert.match(page, /键入听到的假名<\/label>.*<summary>小假名怎么输入？<\/summary>.*<input[^>]+id="lesson-answer".*<div class="study-actions">.*不知道.*确认/u);
  assert.doesNotMatch(studyPage("exit"), /小假名怎么输入/u);
});

test("键入判分保留原题和只读作答框，等待学员进入下一题", () => {
  const page = renderToStaticMarkup(createElement(QuestionBody, {
    question: { id: "q", kind: "word", prompt: "にん" },
    katakana: false,
    busy: false,
    onAnswer() {},
    feedback: { result: { correct: true, answer: "にん" }, raw: "ninn", kana: "にん", continueLabel: "下一题", onContinue() {} },
  }));
  assert.match(page, /study-glyph word" lang="ja">にん<\/p>.*<input[^>]+data-result="correct"[^>]+readOnly=""[^>]*>.*input-preview[^>]*>にん<\/span>.*role="status">答对了.*下一题/u);
  assert.doesNotMatch(page, /不知道|正在确认|type="submit"/u);
});

test("听辨键入答错时保留原音频与输入区，并在下方显示参考答案", () => {
  const page = renderToStaticMarkup(createElement(QuestionBody, {
    question: { id: "q", kind: "listen", audio: "/audio/kana.mp3" },
    katakana: false,
    busy: false,
    onAnswer() {},
    feedback: {
      result: { correct: false, answer: "あ", audio: "/audio/kana.mp3" },
      raw: "i", kana: "い", continueLabel: "查看小结", onContinue() {},
    },
  }));
  assert.match(page, /再听一次.*<input[^>]+data-result="incorrect"[^>]+readOnly=""[^>]*>.*input-preview[^>]*>い<\/span>.*读音有出入.*正确答案.*>あ<\/mark>.*查看小结/u);
  assert.equal(page.match(/<audio[ >]/gu)?.length, 1);
});

test("を和ヲ的新学字卡分开标注读音 o 与键入 wo", () => {
  const hiragana = studyPage("learn", { prompt: "を", reading: "o" });
  const katakana = studyPage("learn", { prompt: "ヲ", reading: "o", pairedKana: "を" }, true);
  for (const page of [hiragana, katakana]) {
    assert.match(page, /<p class="kana-reading">读音 o · 键入 <kbd>wo<\/kbd><\/p>/u);
  }
  assert.doesNotMatch(studyPage("learn", { prompt: "お", reading: "o" }), /<kbd>wo<\/kbd>/u);
});

test("同音假名的新学字卡和五十音图分开显示读音与键入", () => {
  const chart = renderToStaticMarkup(createElement(KanaChart, buildKanaChart(loadContent().knowledgePoints)));
  for (const [hiragana, katakana, reading, key] of [
    ["じ", "ジ", "ji", "ji"], ["ぢ", "ヂ", "ji", "di"], ["ず", "ズ", "zu", "zu"], ["づ", "ヅ", "zu", "du"],
  ]) {
    for (const page of [
      studyPage("learn", { prompt: hiragana, reading }),
      studyPage("learn", { prompt: katakana, reading, pairedKana: hiragana }, true),
    ]) {
      assert.match(page, new RegExp(`读音 ${reading} · 键入 <kbd>${key}</kbd>`, "u"), hiragana);
    }
    assert.ok(chart.includes(`播放 ${hiragana}／${katakana}，读音 ${reading}，键入 ${key}`), hiragana);
  }
  assert.match(chart, /「じ／ぢ」同音.*「ず／づ」同音/u);
  assert.doesNotMatch(studyPage("learn", { prompt: "つ", reading: "tsu" }), /键入 <kbd>du<\/kbd>/u);
});

test("课后小结保留返回操作，并提供影视推荐链接", () => {
  const page = renderToStaticMarkup(createElement(StudyView, {
    state: studyState({ dailyCompleted: true }),
    onUpdate() {},
    onExit() {},
  }));
  assert.match(page, /这一节已完成.*<button[^>]*>返回今日<\/button>/u);
  assert.match(page, /<a[^>]*href="\/media"[^>]*>看看日语影视推荐<\/a>/u);
  assert.doesNotMatch(studyPage("listen"), /href="\/media"/u);
  assert.doesNotMatch(studyPage("exit"), /href="\/media"/u);
});

test("今日只在日课卡显示完成时提供影视推荐链接", () => {
  const renderToday = (overrides: Partial<StudyState>) => renderToStaticMarkup(createElement(Today, {
    study: studyState(overrides),
    minutes: 10,
    busy: false,
    onStart() {},
  }));

  const completed = renderToday({ dailyCompleted: true });
  assert.match(completed, /今天这一节已完成。.*<a[^>]*href="\/media"[^>]*>看看日语影视推荐<\/a>/u);
  const noItems = renderToday({});
  assert.match(noItems, /今天暂时没有要练的字。/u);
  assert.doesNotMatch(noItems, /href="\/media"/u);
  const dueForReview = renderToday({ dailyCompleted: true, due: 1 });
  assert.match(dueForReview, /开始复习/u);
  assert.doesNotMatch(dueForReview, /href="\/media"/u);
});

test("今日只为已完成 N5 正式日课的学员显示 N4，仍保留 N5 日课入口", () => {
  function page(n4StudyEnabled: boolean) {
    return renderToStaticMarkup(createElement(Today, {
      study: { ...studyState(), n5StudyEnabled: true, n4StudyEnabled },
      minutes: 10, busy: false, onStart() {},
    }));
  }
  assert.doesNotMatch(page(false), /href="\/n4"/u);
  assert.match(page(true), /href="\/n4"/u);
  for (const eligible of [false, true]) {
    assert.match(page(eligible), /href="\/regular\/study"/u);
  }
});

test("今日只在启用开发课程时显示 N3 文字课程入口", () => {
  function page(n3StudyEnabled?: boolean) {
    return renderToStaticMarkup(createElement(Today, {
      study: { ...studyState(), n5StudyEnabled: true, n4StudyEnabled: true, n3StudyEnabled },
      minutes: 10, busy: false, onStart() {},
    }));
  }
  assert.doesNotMatch(page(), /href="\/n3"/u);
  assert.doesNotMatch(page(false), /href="\/n3"/u);
  assert.match(page(true), /href="\/n3"[^>]*>进入 N3 文字课程<\/a>/u);
  assert.match(page(true), /href="\/n4"/u);
});

test("今日在进入正式课程前显示复习、新学和可续做的状态", () => {
  const page = (formalToday: NonNullable<Parameters<typeof Today>[0]["study"]>["formalToday"]) =>
    renderToStaticMarkup(createElement(Today, {
      study: { ...studyState(), n3StudyEnabled: true, formalToday },
      startingLevel: "N3", minutes: 10, busy: false, onStart() {},
    }));
  const empty = { review: { available: 0, outstanding: 0 }, newStudyAvailable: false };
  assert.doesNotMatch(page(undefined), /正式课安排/u);
  assert.match(page(empty), /暂无待复习内容.*今日暂无可新学内容/u);
  assert.match(page({ ...empty, newStudyAvailable: true }), /暂无待复习内容.*今日有可新学内容/u);
  assert.match(page({ ...empty, review: { available: 2, outstanding: 3 } }),
    /今日可复习 2 项.*今日暂无可新学内容.*href="\/review"[^>]*>查看今日复习<\/a>/u);
  assert.match(page({ ...empty, review: { available: 0, outstanding: 2 }, newStudyAvailable: true }),
    /2 项到期，留待后续安排.*今日有可新学内容/u);
  assert.match(page({ ...empty, review: { ...empty.review, inProgress: true, sharedInProgress: true }, lessonInProgress: true }),
    /有复习可以继续.*有课程可以继续.*href="\/review"[^>]*>继续今日复习<\/a>/u);
});

test("今日复习完成后不再提示欠题，可选加练与继续作答各有入口", () => {
  const page = (review: NonNullable<StudyState["formalToday"]>["review"]) => renderToStaticMarkup(createElement(Today, {
    study: { ...studyState(), n3StudyEnabled: true, formalToday: { review, newStudyAvailable: true } },
    startingLevel: "N3", minutes: 25, busy: false, onStart() {},
  }));
  const done = { available: 0, outstanding: 4, completedToday: true as const };
  assert.match(page(done), /今日复习已完成.*今日有可新学内容/u);
  assert.doesNotMatch(page(done), /项到期|暂无待复习内容|href="\/review"/u);
  const extra = page({ ...done, extraAvailable: true });
  assert.match(extra, /今日复习已完成.*class="button full" href="\/review"[^>]*>查看加练<\/a>/u);
  assert.doesNotMatch(extra, /有到期内容可加练|查看今日复习/u);
  assert.match(page({ ...done, inProgress: true, sharedInProgress: true }), /有复习可以继续.*继续今日复习/u);
});

test("开发文字课程按开放级别显示入口并优先显示已选起点", () => {
  const page = (n2StudyEnabled = false, n1StudyEnabled = false) => renderToStaticMarkup(createElement(Today, {
    study: { ...studyState(), n5StudyEnabled: true, n3StudyEnabled: true, n2StudyEnabled, n1StudyEnabled },
    advancedLevels: ["N2", "N1"],
    startingLevel: "N1", supplementalLevels: ["N2", "N5"], minutes: 10, busy: false, onStart() {},
  }));
  assert.doesNotMatch(page(), /href="\/(?:n1|n2)"/u);
  assert.match(page(true), /href="\/n2"[^>]*><span>N2 文字课程<\/span>/u);
  assert.doesNotMatch(page(true), /href="\/n1"/u);
  assert.match(page(true, true), /class="button primary full" href="\/n1"[^>]*>进入 N1 文字课程<\/a>/u);
  assert.ok(page(true, true).indexOf('href="/n1"') < page(true, true).indexOf('href="/regular/study"'));
});

test("今日在完整学习数据返回之前显示已确认且启用的高级起点", () => {
  const page = (startingLevel: "N2" | "N1" | "N4" | undefined, advancedLevels: readonly ("N2" | "N1")[], studyPending = true) =>
    renderToStaticMarkup(createElement(Today, { study: null, startingLevel, advancedLevels, studyPending,
      minutes: 10, busy: false, onStart() {} }));

  for (const level of ["N2", "N1"] as const) {
    const html = page(level, ["N2", "N1"]);
    assert.match(html, new RegExp(`class="button primary full" href="/${level.toLowerCase()}"[^>]*>进入 ${level} 文字课程</a>`, "u"));
    assert.match(html, /正在加载学习数据/u);
    assert.doesNotMatch(html, /待复习|可新学|片假名|起步期课程/u);
    assert.equal((html.match(/href="\/n[12]"/gu) ?? []).length, 1);
  }

  for (const html of [page("N1", ["N2"]), page("N2", []), page(undefined, ["N2", "N1"]), page("N4", ["N2", "N1"])]) {
    assert.doesNotMatch(html, /href="\/n[1-4]"/u);
    assert.match(html, /正在加载学习数据/u);
  }

  const failed = page("N2", ["N2", "N1"], false);
  assert.match(failed, /href="\/n2"/u);
  assert.doesNotMatch(failed, /正在加载学习数据/u);
});

test("加载开发课程时可在首次设置选择 N2 与 N1，默认选项保持原范围", () => {
  const profile = (advancedLevels?: ("N2" | "N1")[]) => renderToStaticMarkup(createElement(ProfileForm, {
    profile: null, busy: false, error: "", onSubmit() {}, advancedLevels,
  }));
  assert.doesNotMatch(profile(), /value="(?:N1|N2)"/u);
  for (const level of ["N2", "N1"]) {
    assert.ok(profile(["N2", "N1"]).includes(`name="startingLevel" value="${level}"`));
  }
});

test("初次确认学习起点时需要选择，设置可调整已选起点", () => {
  const form = (profile: Profile | null) => renderToStaticMarkup(createElement(ProfileForm, {
    profile, busy: false, error: "", onSubmit() {},
  }));
  const fresh = form(null);
  assert.match(fresh, /影响后续的新学安排/u);
  assert.equal((fresh.match(/name="startingLevel"/gu) ?? []).length, 4);
  assert.match(fresh, /type="radio" required="" name="startingLevel" value="N4"/u);
  assert.match(fresh, /type="radio" required="" name="startingLevel" value="N3"/u);
  assert.doesNotMatch(fresh, /name="startingLevel"[^>]*checked/u);

  const legacy: Profile = { goals: ["jlpt"], minutes: 10, domains: [], showLearningActivity: false };
  assert.match(form(legacy), /name="startingLevel"/u);
  assert.doesNotMatch(form(legacy), /type="radio" required="" name="startingLevel"/u);
  const selected = form({ ...legacy, startingLevel: "N4", formalStartingLevel: "N3" });
  assert.match(selected, /name="startingLevel" checked="" value="N3"/u);
  assert.doesNotMatch(selected, /name="startingLevel" checked="" value="N4"/u);
  assert.match(selected, /已开始的课程会保留进度/u);
  assert.match(selected, /name="supplementalLevels" value="N4"/u);
  const partial = renderToStaticMarkup(createElement(ProfileForm, {
    profile: { ...legacy, startingLevel: "N1" }, busy: false, error: "", onSubmit() {},
    advancedLevels: ["N2", "N1"], availableSupplements: ["N2", "N5"],
  }));
  assert.match(partial, /name="supplementalLevels" value="N2"/u);
  assert.doesNotMatch(partial, /name="supplementalLevels" value="N4"/u);
});

test("调回假名入门后今日优先安排假名，保留正式课续学入口", () => {
  const page = renderToStaticMarkup(createElement(Today, {
    study: { ...studyState(), n5StudyEnabled: true, n4StudyEnabled: true },
    startingLevel: "beginner", minutes: 10, busy: false, onStart() {},
  }));
  assert.match(page, /今天这一节[\s\S]+href="\/regular\/study"[\s\S]+href="\/n4"/u);
});

test("自选 N4 到 N1 时今日页优先显示本级，较低的正式课程按级别供补学", () => {
  const routes = ["/n1", "/n2", "/n3", "/n4", "/regular/study"];
  const levels = ["N1", "N2", "N3", "N4", "N5"] as const;
  for (const [index, level] of levels.slice(0, 4).entries()) {
    const props = {
      study: { ...studyState(), n5StudyEnabled: true, n4StudyEnabled: true, n3StudyEnabled: index <= 2,
        n2StudyEnabled: index <= 1, n1StudyEnabled: index === 0 },
      minutes: 10, busy: false, onStart() {}, startingLevel: level,
    };
    assert.doesNotMatch(renderToStaticMarkup(createElement(Today, props)), /补学课程|起步期课程/u);
    const page = renderToStaticMarkup(createElement(Today, { ...props, supplementalLevels: levels.slice(index + 1) }));
    assert.match(page, new RegExp(`学习起点 · ${level}`, "u"));
    assert.ok(page.includes(`class="button primary full" href="${routes[index]}"`));
    const optional = page.match(/<section[^>]*aria-labelledby="lower-courses-heading"[^>]*>(.*?)<\/section>/u)?.[1] ?? "";
    assert.match(optional, /补学课程/u);
    assert.deepEqual([...optional.matchAll(/href="([^"]+)"/gu)].map(([, href]) => href), routes.slice(index + 1));
    assert.doesNotMatch(optional, /button primary/u);
    assert.doesNotMatch(page, /今天这一节|可新学假名|平假名阶段测试/u);
  }
  const pageWithoutN5 = renderToStaticMarkup(createElement(Today, {
    study: { ...studyState(), n4StudyEnabled: true },
    minutes: 10, busy: false, onStart() {}, startingLevel: "N4",
  }));
  assert.match(pageWithoutN5, /class="button primary full" href="\/n4"/u);
  assert.doesNotMatch(pageWithoutN5, /补学课程|href="\/regular\/study"|href="\/n[123]"/u);
});

test("自选 N5 的今日页保留原来的日课和假名入口", () => {
  const page = renderToStaticMarkup(createElement(Today, {
    study: { ...studyState(), n5StudyEnabled: true },
    minutes: 10, busy: false, onStart() {}, startingLevel: "N5",
  }));
  assert.match(page, /学习起点 · N5/u);
  assert.match(page, /class="button primary full" href="\/regular\/study".*今天这一节/u);
  assert.doesNotMatch(page, /补学课程/u);
});

test("按拨音分界判对时替换旧预览，明确指出预览与正确读音不同", () => {
  const page = renderToStaticMarkup(createElement(QuestionBody, {
    question: { id: "q", kind: "word", prompt: "まんいち" },
    katakana: false, busy: false, onAnswer() {},
    feedback: { result: { correct: true, answer: "まんいち" }, raw: "manichi", kana: "まにち",
      continueLabel: "下一题", onContinue() {} },
  }));
  assert.doesNotMatch(page, /まにち|答对了/u);
  assert.match(page, /input-preview[^>]*>まんいち.*原预览.*man&#x27;ichi/u);
});
