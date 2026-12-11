import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { after, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import type { MediaRecommendation } from "../src/content/media-recommendations.ts";
import type { StudyState } from "../src/domain/study.ts";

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

function baseStudy(overrides: Partial<StudyState> = {}): StudyState {
  return {
    day: "2026-12-11",
    due: 0,
    newItems: 0,
    dailyCompleted: false,
    starterEnabled: true,
    katakanaEligible: false,
    exitResult: null,
    lesson: null,
    progress: {
      total: 71,
      recognitionVerified: 71,
      listeningVerified: 71,
      recognition: 71,
      listening: 71,
      nextDue: null,
      reviewed: 0,
      learned: 0,
      levelReady: true,
      exitPassed: true,
      kanaGraduated: true,
    },
    ...overrides,
  };
}

test("正式课今日页展示每日时间、突出的今日复习操作与紧凑补学目录列表", async () => {
  const { Today } = await import("../src/app/learning-app.tsx");
  const html = renderToStaticMarkup(createElement(Today, {
    study: {
      ...baseStudy({
        formalToday: { review: { available: 14, outstanding: 14 }, newStudyAvailable: true },
      }),
      n5StudyEnabled: true,
      n4StudyEnabled: true,
      n3StudyEnabled: true,
      n2StudyEnabled: true,
    },
    startingLevel: "N2",
    supplementalLevels: ["N3", "N4", "N5"],
    minutes: 30,
    busy: false,
    onStart() {},
  }));

  assert.match(html, /学习起点 · N2/u);
  assert.match(html, /href="\/settings"[^>]*>每日安排 30 分钟<\/a>/u);
  assert.match(html, /class="button primary full" href="\/review"[^>]*>查看今日复习<\/a>/u);
  assert.match(html, /class="course-directory-list"[\s\S]*href="\/n3"[\s\S]*href="\/n4"[\s\S]*href="\/regular\/study"/u);
  const optional = html.match(/<section[^>]*aria-labelledby="lower-courses-heading"[^>]*>([\s\S]*?)<\/section>/u)?.[1] ?? "";
  assert.doesNotMatch(optional, /class="button/u);
});

test("进度页正式课程能力去冗余单位，并在仅剩五十音图时收拢分区标题", async () => {
  const { Progress } = await import("../src/app/learning-app.tsx");
  const html = renderToStaticMarkup(createElement(Progress, {
    result: {
      activity: { today: { date: "2026-12-11", answers: 0, newItems: 0, reviews: 0, intensity: 0 }, days: [{ date: "2026-12-11", answers: 0, newItems: 0, reviews: 0, intensity: 0 }] },
      n5: { nextDue: null, groups: [], total: 0, percent: 0, mastered: 0, learning: 0, unlearned: 0, unavailable: 0 },
      phases: { kana: { total: 71, recognitionVerified: 71, listeningVerified: 71, levelReady: true, exitPassed: true, kanaGraduated: true }, starter: null },
      formalStudyLevel: "N2",
      formalStudy: {
        dimensions: [
          { dimension: "知义", assessed: 90, mastered: 73 },
          { dimension: "读音", assessed: 86, mastered: 50 },
        ],
      },
    },
    showLearningActivity: false,
  }));

  assert.match(html, /N2 课程能力[\s\S]*已掌握 \/ 已评估/u);
  assert.match(html, /<span>知义<\/span><span class="meter-count">73 \/ 90<\/span>/u);
  assert.doesNotMatch(html, /73 \/ 90 已掌握/u);
  assert.match(html, /工具与速查<\/h2>[\s\S]*href="\/kana"[^>]*>[\s\S]*五十音图/u);
});

test("影视推荐页纳入主应用外壳与顶底导航，且题材筛选默认折叠", async () => {
  const { default: MediaRecommendationsPage } = await import("../src/app/media/page.tsx");
  const { MediaCatalog } = await import("../src/app/media/media-catalog.tsx");

  const pageHtml = renderToStaticMarkup(createElement(MediaRecommendationsPage));
  assert.match(pageHtml, /class="app-shell/u);
  assert.match(pageHtml, /aria-label="学习导航"/u);
  assert.match(pageHtml, /href="\/media"[^>]*aria-current="page"|aria-current="page"[^>]*href="\/media"/u);
  assert.match(pageHtml, /href="\/settings"[^>]*>设置<\/a>/u);

  const sample: MediaRecommendation[] = [{
    id: "work-1",
    titleZh: "日常",
    titleJa: "日常",
    medium: "animation",
    format: "series",
    tags: ["日常", "青春"],
    listeningDifficulty: "easy",
    viewingStatus: "watched",
    description: "轻松搞笑的校园日常。",
  }];
  const catalogHtml = renderToStaticMarkup(createElement(MediaCatalog, { works: sample }));
  assert.match(catalogHtml, /<details[^>]*class="tagDisclosure"[^>]*><summary>题材筛选<\/summary>/u);
  assert.doesNotMatch(catalogHtml, /<details[^>]*class="tagDisclosure"[^>]*open=""/u);
});
