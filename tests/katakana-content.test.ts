import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { loadContent } from "../src/content/load.ts";
import { katakanaEligible, katakanaPracticeWords } from "../src/server/katakana-content.ts";

const catalog = loadContent();

function coreStarterCatalog() {
  const template = catalog.knowledgePoints.find((item) => item.type === "word")!;
  const newWords = Array.from({ length: 140 }, (_, index) => ({
    ...template, id: `test.word.${index}`, form: `例語${index}`,
  }));
  const starterLessons = [...catalog.starterLessons, ...Array.from({ length: 22 }, (_, index) => ({
    ...catalog.starterLessons[2],
    id: `starter.${String(index + 4).padStart(2, "0")}`,
    targets: newWords.slice(Math.floor(index * 140 / 22), Math.floor((index + 1) * 140 / 22)).map(({ id }) => id),
  }))];
  return { starterLessons, knowledgePoints: [...catalog.knowledgePoints, ...newWords] };
}

test("现行三课、缺少核心课、重复词形或缺少核心句型时不开放片假名", () => {
  assert.equal(katakanaEligible(catalog, new Set(catalog.starterLessons.map(({ id }) => id))), false);
  const core = coreStarterCatalog();
  const completed = new Set(core.starterLessons.map(({ id }) => id));
  assert.equal(katakanaEligible(core, completed), true);
  assert.equal(katakanaEligible({ ...core, starterLessons: core.starterLessons.slice(0, -1) }, completed), false);
  assert.equal(katakanaEligible(core, new Set([...completed].filter((id) => id !== "starter.12"))), false);
  const repeatedWord = core.knowledgePoints.map((item) => item.id === "test.word.1" && item.type === "word"
    ? { ...item, form: "例語0" } : item);
  assert.equal(katakanaEligible({ ...core, knowledgePoints: repeatedWord }, completed), false);
  const missingGrammar = core.knowledgePoints.filter(({ id }) => id !== "g.を.対象");
  assert.equal(katakanaEligible({ ...core, knowledgePoints: missingGrammar }, completed), false);
});

test("额外过渡课可选，而且其词汇不计入核心课开课条件", () => {
  const core = coreStarterCatalog();
  const completed = new Set(core.starterLessons.map(({ id }) => id));
  const bridge = { ...core.starterLessons[3], id: "starter.26", targets: ["test.word.0"] };
  assert.equal(katakanaEligible({ ...core, starterLessons: [...core.starterLessons, bridge] }, completed), true);
  const shorterCore = core.starterLessons.map((lesson) => ({
    ...lesson, targets: lesson.targets.filter((id) => id !== "test.word.0"),
  }));
  assert.equal(katakanaEligible({ ...core, starterLessons: [...shorterCore, bridge] }, new Set([...completed, bridge.id])), false);
});

test("外来词沿用复核后的 N5 编号、词形及义项，先修对应常规大小的片假名", () => {
  const fullDraft = JSON.parse(readFileSync("docs/content-staging/n5/full/vocabulary.json", "utf8")) as {
    items: { id: string; form: string; meaning: string }[];
  };
  const reviewed = new Map(fullDraft.items.map((item) => [item.id, item]));
  const kana = new Set(catalog.knowledgePoints.filter(({ type }) => type === "kana").map(({ id }) => id));
  const byForm = new Map(katakanaPracticeWords.map((word) => [word.form, word]));
  assert.equal(byForm.size, katakanaPracticeWords.length);
  assert.ok(byForm.size >= 20);

  for (const { id, form, meaning, prerequisites } of katakanaPracticeWords) {
    assert.deepEqual({ form, meaning }, { form: reviewed.get(id)?.form, meaning: reviewed.get(id)?.meaning });
    assert.match(form, /^[ァ-ヺー]+$/u);
    assert.ok(prerequisites.length > 0);
    assert.equal(prerequisites.length, new Set(prerequisites).size);
    assert.ok(prerequisites.every((prerequisite) => kana.has(prerequisite) && /^k\.[ァ-ヺ]$/u.test(prerequisite)));
  }
  assert.deepEqual(byForm.get("カップ")?.prerequisites, ["k.カ", "k.ツ", "k.プ"]);
  assert.deepEqual(byForm.get("パーティー")?.prerequisites, ["k.パ", "k.テ", "k.イ"]);
  assert.deepEqual(byForm.get("ニュース")?.prerequisites, ["k.ニ", "k.ユ", "k.ス"]);
  assert.deepEqual(byForm.get("コーヒー")?.prerequisites, ["k.コ", "k.ヒ"]);
  assert.ok(byForm.has("コート") && byForm.has("タクシー"));
});
