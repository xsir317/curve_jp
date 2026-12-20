import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { after, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.endsWith(".module.css")) return { url: "data:text/javascript,export default {};", shortCircuit: true };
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

test("主题偏好工具支持规范化、持久化与根节点应用，默认跟随系统", async () => {
  const theme = await import("../src/web/theme.ts");
  assert.equal(theme.normalizeThemePreference(undefined), "system");
  assert.equal(theme.normalizeThemePreference("sepia"), "system");
  assert.equal(theme.normalizeThemePreference("light"), "light");
  assert.equal(theme.normalizeThemePreference("dark"), "dark");

  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
  const root = { dataset: {} as DOMStringMap } as HTMLElement;

  assert.equal(theme.readThemePreference(storage), "system");
  theme.saveThemePreference("dark", storage, root);
  assert.equal(values.get(theme.THEME_STORAGE_KEY), "dark");
  assert.equal(root.dataset.theme, "dark");
  assert.equal(theme.readThemePreference(storage), "dark");

  theme.saveThemePreference("light", storage, root);
  assert.equal(values.get(theme.THEME_STORAGE_KEY), "light");
  assert.equal(root.dataset.theme, "light");

  theme.saveThemePreference("system", storage, root);
  assert.equal(values.has(theme.THEME_STORAGE_KEY), false);
  assert.equal(root.dataset.theme, undefined);

  const failingStorage = {
    getItem() { throw new Error("blocked"); },
    setItem() { throw new Error("blocked"); },
    removeItem() { throw new Error("blocked"); },
  };
  assert.equal(theme.readThemePreference(failingStorage), "system");
  assert.equal(theme.saveThemePreference("dark", failingStorage, root), "dark");
  assert.equal(root.dataset.theme, "dark");
  assert.match(theme.THEME_INIT_SCRIPT, new RegExp(theme.THEME_STORAGE_KEY.replace(".", "\\."), "u"));
});

test("根布局打包日文常规与粗字重并内联首绘前主题脚本", () => {
  const layout = readFileSync(new URL("../src/app/layout.tsx", import.meta.url), "utf8");
  assert.match(layout, /@fontsource\/noto-sans-jp\/400\.css/u);
  assert.match(layout, /@fontsource\/noto-sans-jp\/500\.css/u);
  assert.match(layout, /@fontsource\/noto-sans-jp\/700\.css/u);
  assert.match(layout, /suppressHydrationWarning/u);
  assert.match(layout, /THEME_INIT_SCRIPT/u);
});

test("全局样式补齐手动主题、基础排版、按键、折叠面板与焦点框线约束", () => {
  const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");
  assert.match(css, /:root\[data-theme="dark"\]/u);
  assert.match(css, /:root\[data-theme="light"\]/u);
  assert.match(css, /:root:not\(\[data-theme="light"\]\)/u);
  assert.match(css, /\[tabindex="-1"\]:focus-visible/u);
  assert.match(css, /a:not\(\[class\]\)/u);
  assert.match(css, /\bh3\b/u);
  assert.match(css, /ul:not\(\[class\]\)/u);
  assert.match(css, /ol:not\(\[class\]\)/u);
  assert.match(css, /\bkbd\b/u);
  assert.match(css, /\.button:not\(:disabled, \[data-answer-option\]\):hover\s*\{[^}]*border-color:[^}]*background: var\(--surface-hover\)/u);
  assert.match(css, /\.button:not\(:disabled\):active/u);
  assert.match(css, /details\s*>\s*summary:not\(\[class\]\)/u);
});

test("所有学习选择题仅给答案按钮标记悬停豁免，普通操作按钮仍有悬停色", () => {
  for (const file of [
    "study-view", "starter-concepts-view", "starter-review-view", "regular/study/view",
    "course-study-view", "regular-material-view", "regular/listening/view",
  ]) {
    const view = readFileSync(new URL("../src/app/" + file + ".tsx", import.meta.url), "utf8");
    assert.match(view, /options\??\.map\([^<]*<button\s+[^>]*data-answer-option/u, file);
    assert.equal(view.match(/data-answer-option/gu)?.length, 1, file);
  }
});

test("设置页提供单列学习起点、时长快捷档位、手动主题切换和保存提示", async () => {
  const { ProfileForm, ThemeSettings } = await import("../src/app/learning-app.tsx");
  const formHtml = renderToStaticMarkup(createElement(ProfileForm, {
    profile: { goals: ["jlpt"], minutes: 20, domains: [], showLearningActivity: false, startingLevel: "N2" },
    busy: false,
    error: "",
    savedMessage: "设置已保存。",
    onSubmit() {},
    advancedLevels: ["N2", "N1"],
  }));
  assert.match(formHtml, /class="radio-list"[\s\S]*name="startingLevel"/u);
  assert.match(formHtml, /aria-label="常用学习时间"/u);
  assert.match(formHtml, /aria-pressed="true"[^>]*>20 分钟<\/button>/u);
  assert.match(formHtml, /aria-pressed="false"[^>]*>30 分钟<\/button>/u);
  assert.match(formHtml, /role="status"[^>]*>设置已保存。<\/p>/u);

  const themeHtml = renderToStaticMarkup(createElement(ThemeSettings));
  assert.match(themeHtml, /外观主题/u);
  assert.match(themeHtml, /跟随系统/u);
  assert.match(themeHtml, /浅色/u);
  assert.match(themeHtml, /深色/u);
  assert.match(themeHtml, /name="themePreference"[^>]*checked=""[^>]*value="system"|name="themePreference"[^>]*value="system"[^>]*checked=""/u);
});
