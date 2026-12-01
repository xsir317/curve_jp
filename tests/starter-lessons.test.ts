import assert from "node:assert/strict";
import { test } from "node:test";
import { checkContentReferences, loadContent } from "../src/content/load.ts";

test("起步期前三课加载固定对话、逐句听写和替换练习", () => {
  const { starterLessons, materials } = loadContent();
  const firstBatch = starterLessons.slice(0, 3);
  const byId = new Map(materials.map((material) => [material.id, material]));

  assert.deepEqual(firstBatch.map(({ id }) => id), ["starter.01", "starter.02", "starter.03"]);
  for (const lesson of firstBatch) {
    assert.ok(lesson.dialogue.length >= 2 && lesson.dialogue.length <= 3);
    assert.ok(lesson.dialogue.includes(lesson.dictation));
    assert.ok(!lesson.dialogue.includes(lesson.substitution));
    for (const id of [...lesson.dialogue, lesson.substitution]) {
      const material = byId.get(id);
      assert.ok(material);
      assert.equal(material.kind, "sentence");
      assert.equal(material.source, "curated");
      assert.match(material.reading, /^[\p{Script=Hiragana}ー、。！？\s]+$/u);
    }
  }
  assert.equal(byId.get(firstBatch[0].dictation)?.reading, "それはみずですか。");
  assert.equal(firstBatch[1].dictation, "s.n5.w.049");
  assert.equal(byId.get(firstBatch[1].substitution)?.reading, "へやにみずがあります。");
});

test("课程引用必须唯一，对话与练习必须指向正确的语料", () => {
  const catalog = loadContent();
  const [first, ...rest] = catalog.starterLessons;
  const validate = (lesson: typeof first) => checkContentReferences({ ...catalog, starterLessons: [lesson, ...rest] });

  assert.throws(() => checkContentReferences({ ...catalog, starterLessons: [first, first] }), /重复的起步期课程/);
  assert.throws(() => validate({ ...first, dialogue: [first.dialogue[0], first.dialogue[0]] }), /对话句重复/);
  assert.throws(() => validate({ ...first, dialogue: [first.dialogue[0], "s.missing"] }), /找不到语料 s\.missing/);
  assert.throws(() => validate({ ...first, dictation: first.substitution }), /听写句必须来自本课对话/);
  assert.throws(() => validate({ ...first, substitution: first.dialogue[0] }), /替换练习必须有独立语料/);
});

test("目标知识点在本课出现，替换练习使用已经见过的材料", () => {
  const catalog = loadContent();
  const [first, ...rest] = catalog.starterLessons;
  assert.throws(() => checkContentReferences({
    ...catalog, starterLessons: [{ ...first, targets: ["w.駅.1"] }, ...rest],
  }), /本课对话缺少目标知识点 w\.駅\.1/);
  assert.throws(() => checkContentReferences({
    ...catalog,
    materials: catalog.materials.map((material) => material.id === first.substitution
      ? { ...material, items: [...material.items, "w.魚.1"] } : material),
  }), /替换练习使用了尚未出现的知识点 w\.魚\.1/);
});

test("起步期拒绝片假名词和带汉字的假名读音", () => {
  const catalog = loadContent();
  const firstId = catalog.starterLessons[0].dialogue[0];
  for (const changes of [
    { text: "それはパンですか。" },
    { reading: "それは水ですか。" },
    { items: ["w.パン.1"] },
  ]) {
    assert.throws(() => checkContentReferences({
      ...catalog,
      materials: catalog.materials.map((material) => material.id === firstId ? { ...material, ...changes } : material),
    }), /片假名|假名读音/);
  }
});

test("语法复习只引用本课目标和含有该目标的本课例句，同维度不能重复", () => {
  const catalog = loadContent();
  const [first, ...rest] = catalog.starterLessons;
  const review = first.grammarReview?.[0];
  assert.ok(review?.dimension === "产出");
  const validate = (grammarReview: typeof first.grammarReview) =>
    checkContentReferences({ ...catalog, starterLessons: [{ ...first, grammarReview }, ...rest] });
  assert.throws(() => validate([{ ...review, item: "w.これ.1" }]), /对应本课语法/);
  assert.throws(() => validate([{ ...review, material: "s.starter.02.a" }]), /包含目标语法的本课语料/);
  assert.throws(() => validate([{ ...review, item: "g.か.疑問" }]), /包含目标语法的本课语料/);
  assert.throws(() => validate([review, review]), /重复.*语法复习题/);
});
