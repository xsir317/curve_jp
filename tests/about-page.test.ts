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

test("关于页可直接打开，集中列课程来源、改动与许可", async () => {
  const { default: AboutPage } = await import("../src/app/about/page.tsx");
  const page = renderToStaticMarkup(createElement(AboutPage));
  assert.match(page, /<h1>关于 Curve<\/h1>/u);
  assert.match(page, /id="course-sources"/u);
  assert.match(page, /OpenJLPT 0\.3\.0/u);
  assert.match(page, /0d1d3410bec90bd4098a7c72de820543cb4f707c\/NOTICE\.md/u);
  for (const credit of ["Jonathan Waller", "JMdict", "KANJIDIC2", "EDRDG", "Tatoeba"]) {
    assert.ok(page.includes(credit), `缺少署名 ${credit}`);
  }
  assert.match(page, /派生索引.*creativecommons\.org\/licenses\/by-sa\/4\.0/u);
  assert.match(page, /Curve 编写/u);
  assert.match(page, /jpf\.go\.jp\/.*test\//u);
  assert.match(page, /href="\/"/u);
});

test("设置与文字课目录有来源入口，课内不再内嵌整段署名", async () => {
  const { CourseStudyView } = await import("../src/app/course-study-view.tsx");
  const courseSource = readFileSync(new URL("../src/app/course-study-view.tsx", import.meta.url), "utf8");
  const appSource = readFileSync(new URL("../src/app/learning-app.tsx", import.meta.url), "utf8");
  assert.match(appSource, /href="\/about"[^>]*>关于<\/Link>/u);
  assert.match(courseSource, /href="\/about#course-sources"[^>]*>课程来源与许可<\/Link>/u);
  assert.doesNotMatch(courseSource, /evanclan\/OpenJLPT|creativecommons\.org/u);
  const page = renderToStaticMarkup(createElement(CourseStudyView, { level: "N3" }));
  assert.match(page, /正在加载课程/u);
  assert.doesNotMatch(page, /课程来源与许可|OpenJLPT/u);
});

test("设置为已开放的高级课程显示选修开关并呈现保存的偏好", async () => {
  const { ProfileForm } = await import("../src/app/learning-app.tsx");
  const props = { profile: { goals: ["jlpt"], minutes: 20, domains: [], showLearningActivity: false },
    busy: false, error: "", onSubmit: () => {} };
  const withoutAdvanced = renderToStaticMarkup(createElement(ProfileForm, props));
  assert.doesNotMatch(withoutAdvanced, /name="includeAdvancedElectives"/u);
  const preferences = (includeAdvancedElectives: boolean) => renderToStaticMarkup(createElement(ProfileForm,
    { ...props, advancedLevels: ["N2", "N1"], profile: { ...props.profile, includeAdvancedElectives } }));
  assert.match(preferences(false), /学习 N2、N1 选修词汇/u);
  const checkedElectives = /<input(?=[^>]*name="includeAdvancedElectives")(?=[^>]*checked="")/u;
  assert.doesNotMatch(preferences(false), checkedElectives);
  assert.match(preferences(true), checkedElectives);
});
