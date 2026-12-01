import assert from "node:assert/strict";
import { test } from "node:test";
import { loadContent } from "../src/content/load.ts";
import type { LearnerEvent } from "../src/domain/learner.ts";
import { buildN5Progress } from "../src/server/n5-progress.ts";

const catalog = loadContent();
const now = new Date("2026-12-01T09:30:00Z");

function answer(item: string, dim: "认读" | "听辨", options: Partial<Extract<LearnerEvent, { outcome: unknown }>> = {}): LearnerEvent {
  return {
    user: "u1", item, dim, ts: "2026-12-01T09:00:00Z",
    outcome: "pass", evidence: "strong", modality: "typed", ...options,
  };
}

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
