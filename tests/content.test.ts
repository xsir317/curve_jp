import assert from "node:assert/strict";
import { test } from "node:test";
import { checkContentReferences, loadContent } from "../src/content/load.ts";

test("仓库里的假名覆盖两套现代五十音，N5 草稿可被数据层读取", () => {
  const catalog = loadContent();
  const kana = catalog.knowledgePoints.filter((item) => item.type === "kana");
  const hiragana = [..."あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをんがぎぐげござじずぜぞだぢづでどばびぶべぼぱぴぷぺぽ"];
  const katakana = hiragana.map((form) => String.fromCharCode(form.charCodeAt(0) + 0x60));
  assert.deepEqual(new Set(kana.map(({ form }) => form)), new Set([...hiragana, ...katakana]));
  assert.equal(kana.length, hiragana.length + katakana.length);

  const words = catalog.knowledgePoints.filter((item) => item.type === "word");
  assert.ok(new Set(words.map(({ form }) => form)).size >= 50);
  assert.ok(words.filter(({ form }) => form === "聞く").length >= 2);
  assert.ok(catalog.knowledgePoints.filter((item) => item.type === "grammar").length >= 5);
  assert.ok(catalog.vocabularySkeleton.length >= 650);
  assert.ok(catalog.vocabularySkeleton.every(({ levels }) => levels.length === 1 && levels[0] === "N5"));
  assert.ok(catalog.materials.length >= 55);
});

test("同一份内容禁止重复标识和悬空引用", () => {
  const catalog = loadContent();
  const [firstItem] = catalog.knowledgePoints;
  assert.throws(
    () => checkContentReferences({ ...catalog, knowledgePoints: [...catalog.knowledgePoints, firstItem] }),
    /重复的知识点/,
  );

  const [firstMaterial, ...otherMaterials] = catalog.materials;
  const invalidMaterial = { ...firstMaterial, items: [...firstMaterial.items, "w.missing.1"] };
  assert.throws(
    () => checkContentReferences({ ...catalog, materials: [invalidMaterial, ...otherMaterials] }),
    /找不到知识点 w\.missing\.1/,
  );

  const [firstExplanation, ...otherExplanations] = catalog.explanations;
  const invalidExplanation = { ...firstExplanation, examples: ["s.missing"] };
  assert.throws(
    () => checkContentReferences({ ...catalog, explanations: [invalidExplanation, ...otherExplanations] }),
    /找不到语料 s\.missing/,
  );
});

test("N5 参考词形采用教学写法，同形词保留经复核的读法", () => {
  const catalog = loadContent();
  const vocabulary = new Map(catalog.vocabularySkeleton.map(({ form, readings }) => [form, readings]));
  for (const [older, preferred] of [
    ["煩い", "うるさい"], ["終る", "終わる"], ["御飯", "ご飯"], ["温い", "ぬるい"],
    ["晩御飯", "晩ご飯"], ["昼御飯", "昼ご飯"], ["曲る", "曲がる"],
  ]) {
    assert.ok(vocabulary.has(preferred), preferred);
    assert.ok(!vocabulary.has(older), older);
  }
  for (const [form, readings] of [
    ["何", ["なに", "なん"]], ["一月", ["ひとつき", "いちがつ"]],
    ["毎月", ["まいつき", "まいげつ"]], ["毎年", ["まいとし", "まいねん"]],
    ["昨夜", ["さくや", "ゆうべ"]], ["私", ["わたし", "わたくし"]],
  ] as const) {
    assert.deepEqual(vocabulary.get(form), [...readings], form);
  }
});

test("N5 的共享汉字词干保留同形线索并按义项标注差别", () => {
  const words = loadContent().knowledgePoints.filter((item) => item.type === "word");
  const byId = new Map(words.map((word) => [word.id, word]));
  for (const id of [
    "w.お茶.1", "w.ご飯.1", "w.行く.1", "w.来る.1", "w.帰る.1", "w.食べる.1",
    "w.飲む.1", "w.見る.1", "w.聞く.1", "w.読む.1", "w.書く.1", "w.買う.1", "w.会う.1",
  ]) {
    assert.equal(byId.get(id)?.zh_relation, "同形近义", id);
    assert.ok(byId.get(id)?.zh_trap, id);
  }
  assert.equal(byId.get("w.聞く.2")?.zh_relation, "同形异义");
  assert.match(byId.get("w.聞く.2")?.zh_trap ?? "", /先生に聞く/);
  assert.equal(byId.get("w.学生.1")?.zh_relation, "同形同义");
});
