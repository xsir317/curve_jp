import assert from "node:assert/strict";
import { test } from "node:test";
import { loadContent } from "../src/content/load.ts";
import type { LearnerEvent } from "../src/domain/learner.ts";
import { buildN5Progress } from "../src/server/n5-progress.ts";

const catalog = loadContent();
const now = new Date("2026-12-01T09:30:00Z");

function answer(item: string, dim: "认读" | "读音" | "听辨" | "接续" | "产出", options: Partial<Extract<LearnerEvent, { outcome: unknown }>> = {}): LearnerEvent {
  return {
    user: "u1", item, dim, ts: "2026-12-01T09:00:00Z",
    outcome: "pass", evidence: "strong", modality: "typed", ...options,
  };
}

test("词汇进度按当前可验证的义项和维度统计，已学但缺少适用录音的词不压低听辨", () => {
  const progress = buildN5Progress({
    catalog: { ...catalog, vocabularyAudio: catalog.vocabularyAudio.filter(({ items }) => !items.includes("w.水.1")) },
    events: [
      answer("w.水.1", "读音"), answer("w.水.1", "听辨"),
      answer("w.お茶.1", "读音"), answer("w.お茶.1", "听辨"),
      answer("w.お茶.1", "产出", { evidence: "weak" }),
      answer("w.図書館.1", "产出"), answer("w.これ.1", "读音"),
    ],
    completedStarterLessons: new Set(["starter.01"]), user: "u1", now,
  });
  const words = progress.groups.find(({ id }) => id === "words")!;
  assert.deepEqual(words.dimensions, [
    { label: "读音", mastered: 2, total: 2 },
    { label: "听辨", mastered: 1, total: 3 },
    { label: "产出", mastered: 0, total: 4 },
  ]);
  assert.equal(words.items.find(({ id }) => id === "word:水")?.state, "learning");
  assert.equal(words.items.find(({ id }) => id === "word:図書館")?.state, "unavailable");
  assert.deepEqual(words.wordPractice, { dimension: "产出", comparedWith: "读音", fewer: 2 });
});

test("语法进度只统计已开放且有独立作答的维度", () => {
  const completedStarterLessons = new Set(["starter.02"]);
  const events = [
    answer("g.ます.1", "接续"),
    answer("g.ます.1", "产出", { evidence: "weak" }),
    answer("g.は.主題", "产出"),
  ];
  const view = (attempts: LearnerEvent[]) => buildN5Progress({ catalog, events: attempts, user: "u1", now,
    completedStarterLessons }).groups.find(({ id }) => id === "grammar")!;
  const partial = view(events);
  assert.equal(partial.items.find(({ id }) => id === "masu")?.state, "learning");
  assert.equal(partial.items.find(({ id }) => id === "wa")?.state, "unavailable");
  assert.equal(partial.dimensions.find(({ label }) => label === "理解")?.total, 0);
  assert.equal(view([...events, answer("g.ます.1", "产出")]).items.find(({ id }) => id === "masu")?.state, "mastered");
});

test("动作相手的对照依赖已可单独验证的动作对象助词", () => {
  const partner = catalog.knowledgePoints.find(({ id }) => id === "g.に.相手");
  assert.ok(partner?.relations.prereq.includes("g.を.対象"));
  assert.ok(catalog.starterLessons.some(({ grammarReview }) =>
    grammarReview?.some(({ item, dimension }) => item === "g.を.対象" && dimension === "产出")));
});

test("0 到 N5 的计划总量按假名、参考词形和参考句型计算，未开放内容独立显示", () => {
  const progress = buildN5Progress({ catalog, events: [], user: "u1", now });
  assert.equal(progress.total, 897);
  assert.equal(progress.unlearned, 71);
  assert.equal(progress.unavailable, 826);
  assert.equal(progress.percent, 0);
  assert.equal(progress.nextDue, null);
  assert.deepEqual(progress.groups.map(({ id, total, unavailable }) => ({ id, total, unavailable })), [
    { id: "hiragana", total: 71, unavailable: 0 },
    { id: "katakana", total: 71, unavailable: 71 },
    { id: "words", total: 674, unavailable: 674 },
    { id: "grammar", total: 81, unavailable: 81 },
  ]);
});

test("仅强作答计入已学，两个维度都保持掌握才计入课程进度", () => {
  const events = [
    answer("k.あ", "认读"), answer("k.あ", "听辨"),
    answer("k.い", "认读"), answer("k.う", "听辨", { outcome: "fail" }),
    answer("k.え", "认读", { evidence: "weak" }), answer("k.お", "认读", { user: "u2" }),
    answer("k.か", "认读", { ts: "2026-12-01T09:45:00Z" }),
  ];
  const progress = buildN5Progress({ catalog, events, user: "u1", now });
  assert.equal(progress.mastered, 1);
  assert.equal(progress.learning, 2);
  assert.equal(progress.unlearned, 68);
  assert.equal(progress.percent, 0.1);
  const hiragana = progress.groups.find(({ id }) => id === "hiragana")!;
  assert.deepEqual(hiragana.items.slice(0, 6).map(({ label, detail, state }) => [label, detail, state]), [
    ["あ", "a", "mastered"], ["い", "i", "learning"], ["う", "u", "learning"],
    ["え", "e", "unlearned"], ["お", "o", "unlearned"], ["か", "ka", "unlearned"],
  ]);
  assert.deepEqual(hiragana.dimensions, [
    { label: "认读", mastered: 2, total: 71 }, { label: "听辨", mastered: 1, total: 71 },
  ]);
});

test("假名进度按目录核对题目，其他阶段或目录外的作答不影响下次复习", () => {
  const events = [answer("k.カ", "认读"), answer("k.已删条目", "听辨")];
  const progress = buildN5Progress({ catalog, events, user: "u1", now });
  assert.equal(progress.nextDue, null);
  assert.equal(progress.unlearned, 71);
});

test("复习答错或保持率下降时，从已掌握退回已学待掌握", () => {
  const events = [answer("k.あ", "认读"), answer("k.あ", "听辨")];
  const afterMiss = buildN5Progress({ catalog, user: "u1", now, events: [
    ...events, answer("k.あ", "听辨", { outcome: "fail", ts: "2026-12-01T09:10:00Z" }),
  ] });
  const afterDue = buildN5Progress({ catalog, events, user: "u1", now: new Date("2026-12-31T09:30:00Z") });
  assert.equal(afterDue.mastered, 1);
  assert.equal(afterDue.nextDue, "2026-12-01T09:10:00.000Z");
  const later = buildN5Progress({ catalog, events, user: "u1", now: new Date("2027-12-01T09:30:00Z") });
  for (const progress of [afterMiss, later]) {
    assert.equal(progress.mastered, 0);
    assert.equal(progress.learning, 1);
    assert.equal(progress.percent, 0);
  }
  assert.equal(afterMiss.nextDue, "2026-12-01T09:10:00.000Z");
  assert.deepEqual(afterMiss.groups[0].dimensions.map(({ mastered }) => mastered), [1, 0]);
  assert.deepEqual(later.groups[0].dimensions.map(({ mastered }) => mastered), [0, 0]);
});
