import assert from "node:assert/strict";
import { test } from "node:test";
import type { MasteryDimension } from "../src/domain/content.ts";
import { MasterySchema, type LearnerEvent } from "../src/domain/learner.ts";
import { isMastered, replayMastery } from "../src/server/mastery.ts";
import { planStudyDay, type StudyTarget } from "../src/server/study-planner.ts";

const date = "2026-12-01";
const now = new Date(`${date}T09:30:00Z`);
const earlier = `${date}T09:00:00Z`;

function answer(
  item: string,
  dim: MasteryDimension,
  settings: Partial<Extract<LearnerEvent, { outcome: unknown }>> = {},
): LearnerEvent {
  return { user: "u1", ts: earlier, item, dim, outcome: "pass", evidence: "strong", modality: "typed", ...settings };
}

function target(id: string, dimensions: MasteryDimension[], settings: Partial<StudyTarget> = {}): StudyTarget {
  return { id, dimensions, prerequisites: [], introductionSeconds: 20, answerSeconds: 15, ...settings };
}

test("按知识点和维度重放多种内容，只处理当前学员时限内的强作答", () => {
  const events = [
    answer("recipe", "读音", { outcome: "fail", ts: `${date}T09:20:00Z` }),
    { user: "u1", ts: earlier, kind: "concept_read", concept: "verb-type" } as const,
    answer("recipe", "听辨"),
    answer("k.か", "认读"),
    answer("particle-order", "产出"),
    answer("recipe", "读音"),
    answer("recipe", "产出", { evidence: "weak" }),
    answer("other-word", "读音", { user: "u2" }),
    answer("particle-order", "接续", { ts: `${date}T10:00:00Z` }),
  ];
  const cards = replayMastery(events, "u1", now);
  assert.deepEqual(new Set(cards.map(({ item, dim }) => `${item}:${dim}`)), new Set([
    "recipe:读音", "recipe:听辨", "k.か:认读", "particle-order:产出",
  ]));
  const reading = cards.find(({ item, dim }) => item === "recipe" && dim === "读音")!;
  assert.equal(reading.lastOutcome, "fail");
  assert.equal(reading.hasPassed, true);
  assert.equal(isMastered(reading), false);
});

test("到期可以仍掌握，持续遗忘或新的答错及求助会影响当前掌握", () => {
  const event = answer("recipe", "听辨");
  const afterDue = new Date("2026-12-31T09:30:00Z");
  const [card] = replayMastery([event], "u1", afterDue);
  assert.ok(Date.parse(card.due) <= afterDue.getTime());
  assert.equal(MasterySchema.shape.due.parse(card.due), card.due);
  assert.ok(card.retrievability < 0.9);
  assert.equal(isMastered(card), true);
  assert.equal(isMastered({ ...card, retrievability: 0.8 }), true);
  assert.equal(isMastered({ ...card, retrievability: 0.7999 }), false);
  assert.equal(isMastered(replayMastery([event], "u1", new Date("2027-12-01T09:30:00Z"))[0]), false);
  for (const outcome of ["fail", "hint"] as const) {
    const [after] = replayMastery([event, answer("recipe", "听辨", { outcome })], "u1", now);
    assert.equal(after.lastOutcome, outcome);
    assert.equal(after.hasPassed, true);
    assert.equal(isMastered(after), false);
  }
});

test("重要程度改变长期复习间隔，常规沿用旧间隔，答错仍按相同短期规则重学", () => {
  const items = ["high", "normal", "low"] as const;
  const importance = new Map(items.map((item) => [item, item] as const));
  const review = ["01", "02", "05", "12", "22"].flatMap((day) =>
    items.map((item) => answer(item, "读音", { ts: `2026-11-${day}T09:00:00.000Z` })));
  const byItem = new Map(replayMastery(review, "u1", now, importance).map((card) => [card.item, card]));
  assert.ok(byItem.get("high")!.due < byItem.get("normal")!.due);
  assert.ok(byItem.get("normal")!.due < byItem.get("low")!.due);
  assert.deepEqual(byItem.get("normal"), replayMastery(review, "u1", now).find(({ item }) => item === "normal"));

  const later = new Date("2026-12-31T09:35:00.000Z");
  const failures = items.map((item) => answer(item, "读音", { ts: "2026-12-31T09:30:00.000Z", outcome: "fail" }));
  const relearning = replayMastery([...review, ...failures], "u1", later, importance);
  assert.ok(relearning.every(({ due, lastOutcome }) => due === "2026-12-31T09:40:00.000Z" && lastOutcome === "fail"));
});

test("到期待复习优先，按不同题目耗时、精确预算和完整的新学单元生成计划", () => {
  const mastery = replayMastery([
    answer("recipe", "读音"), answer("particle-order", "理解", { outcome: "fail" }),
  ], "u1", now);
  const targets = [
    target("recipe", ["读音", "听辨"], { answerSeconds: (dim) => dim === "读音" ? 15 : 20 }),
    target("particle-order", ["理解"], { answerSeconds: 10 }),
    target("k.ら", ["认读", "听辨"], { introductionSeconds: 10, answerSeconds: 10 }),
  ];
  const input = { date, now, mastery, targets };
  const reviews = [
    { kind: "review", item: "recipe", dim: "听辨" },
    { kind: "review", item: "particle-order", dim: "理解" },
    { kind: "review", item: "recipe", dim: "读音" },
  ];
  assert.deepEqual(planStudyDay({ ...input, budgetMinutes: 0.5 }), {
    date, estimatedSeconds: 30, steps: reviews.slice(0, 2),
  });
  assert.deepEqual(planStudyDay({ ...input, budgetMinutes: 1.24 }), { date, estimatedSeconds: 45, steps: reviews });
  assert.deepEqual(planStudyDay({ ...input, budgetMinutes: 1.25 }), {
    date, estimatedSeconds: 75, steps: [...reviews,
      { kind: "learn", item: "k.ら" },
      { kind: "practice", item: "k.ら", dim: "认读" },
      { kind: "practice", item: "k.ら", dim: "听辨" },
    ],
  });
  assert.deepEqual(planStudyDay({ ...input, budgetMinutes: 2, reviewOnly: true }).steps, reviews);
  assert.deepEqual(planStudyDay({ ...input, budgetMinutes: 0 }).steps, []);
});

test("新学用前置项自己的全部维度，允许跨类型和阶段，已学项仍可复习", () => {
  const targets = [
    target("recipe", ["读音", "产出"], { prerequisites: ["k.か"] }),
    target("particle-order", ["理解"], { prerequisites: ["recipe"] }),
    target("missing-reference", ["读音"], { prerequisites: ["unknown-item"] }),
    target("unopened", ["读音"]),
  ];
  const input = {
    date, now, targets, budgetMinutes: 10,
    prerequisiteTargets: [{ id: "k.か", dimensions: ["认读", "听辨"] as const }],
    isNewEligible: ({ id }: StudyTarget) => id !== "unopened",
  };
  const recognition = answer("k.か", "认读");
  const listening = answer("k.か", "听辨");
  const first = planStudyDay({ ...input, mastery: replayMastery([recognition], "u1", now) });
  assert.deepEqual(first.steps, []);
  const next = planStudyDay({ ...input, mastery: replayMastery([recognition, listening], "u1", now) });
  assert.deepEqual(next.steps.filter(({ kind }) => kind === "learn"), [{ kind: "learn", item: "recipe" }]);

  const wordReading = answer("recipe", "读音");
  const wordUsage = answer("recipe", "产出");
  const withUnavailablePrerequisite = planStudyDay({
    ...input, mastery: replayMastery([wordReading, wordUsage, answer("unopened", "读音")], "u1", now),
  });
  assert.deepEqual(withUnavailablePrerequisite.steps, [
    { kind: "review", item: "recipe", dim: "读音" },
    { kind: "review", item: "recipe", dim: "产出" },
    { kind: "review", item: "unopened", dim: "读音" },
    { kind: "learn", item: "particle-order" },
    { kind: "practice", item: "particle-order", dim: "理解" },
  ]);
});
