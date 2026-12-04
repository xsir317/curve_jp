import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { readN5TeachingCatalog } from "../src/content/load.ts";
import { loadN5StudyCurriculum } from "../src/content/n5-study-curriculum.ts";
import { TeachingCardBatchSchema, validateTeachingCards } from "../src/content/teaching-cards.ts";

function readDraft(): unknown {
  const path = new URL("../docs/content-staging/n4/draft/teaching-cards.json", import.meta.url);
  return JSON.parse(readFileSync(path, "utf8"));
}

test("N4 七张暂存卡各自标明复习、扩展或新授", () => {
  const { cards, points, exercises } = TeachingCardBatchSchema.parse(readDraft());
  assert.equal(cards.length, 7);
  assert.ok(cards.every(({ level }) => level === "N4"));
  assert.deepEqual(cards.filter(({ mode }) => mode === "review").map(({ pointId }) => pointId).sort(),
    ["w.くれる.1", "w.もらう.1", "w.ケーキ.1"]);
  const reviewedAgain = cards.filter(({ mode }) => mode === "review");
  assert.ok(reviewedAgain.every(({ practice }) => practice.every(({ requirementId }) => !requirementId)));
  const extensions = cards.filter(({ mode }) => mode === "extend");
  assert.deepEqual(extensions.map(({ pointId }) => pointId).sort(),
    ["g.n5.nakereba-naranai-nakute-wa-ikenai", "g.n5.te-mo-ii", "w.明日.1"]);
  const tomorrow = extensions.find(({ pointId }) => pointId === "w.明日.1");
  assert.ok(tomorrow);
  assert.ok(tomorrow.displayReadings?.includes("あす"));
  const situation = tomorrow.practice.find(({ requirementId }) => requirementId !== undefined);
  assert.ok(situation);
  assert.ok(situation.exerciseIds.some((id) => exercises.find((exercise) =>
    exercise.id === id)?.accepted.includes("あす")));
  assert.deepEqual(cards.filter(({ mode }) => mode === "introduce").map(({ pointId }) => pointId), ["w.開く.2"]);
  assert.deepEqual(points.map(({ id, levels }) => [id, levels]), [["w.開く.2", ["N4"]]]);
});

test("N4 样卡的复核修订区分对照先修、共享练习和题后反馈", () => {
  const { cards, points, exercises, materials } = TeachingCardBatchSchema.parse(readDraft());
  const opening = points.find(({ id }) => id === "w.開く.2");
  assert.ok(opening);
  assert.deepEqual(opening.usage, ["动词・五段", "他动词"]);
  assert.deepEqual(opening.relations.prereq, ["w.開く.1"]);
  const cardsById = new Map(cards.map((card) => [card.id, card]));
  assert.ok(cardsById.get("card.n4.v511")?.practice.some(({ dimension }) => dimension === "知义"));
  for (const id of ["card.n4.v183", "card.n4.v582"]) {
    const practice = cardsById.get(id)?.practice;
    assert.equal(practice?.length, 1);
    assert.equal(practice?.[0].dimension, "知义");
    assert.equal(practice?.[0].requirementId, undefined);
  }
  assert.deepEqual(cardsById.get("card.n4.v190")?.practice, []);
  const tomorrow = exercises.find(({ id }) => id === "q.n4.v013.reading-context");
  assert.deepEqual(tomorrow?.accepted, ["あす"]);
  assert.match(tomorrow?.feedback ?? "", /あした.*あす/u);
  assert.ok(materials.find(({ id }) => id === "s.n4.v511")?.items.includes("w.本.1"));
});

test("用实际 N5 r7 核对 N4 草稿引用，N5 组题继续使用原目录", {
  skip: !process.env.CURVE_N5_CURRICULUM_CHECK_DIR && "需挂载 N5 正式目录并设置 CURVE_N5_CURRICULUM_CHECK_DIR",
}, () => {
  const directory = process.env.CURVE_N5_CURRICULUM_CHECK_DIR!;
  const baseline = readN5TeachingCatalog(directory);
  assert.ok(baseline);
  const savedCatalog = structuredClone(baseline);
  const before = loadN5StudyCurriculum(baseline, directory);
  const draft = validateTeachingCards(readDraft(), baseline);
  assert.deepEqual(baseline, savedCatalog);
  const currentCatalog = readN5TeachingCatalog(directory);
  assert.deepEqual(currentCatalog, savedCatalog);
  assert.ok(currentCatalog);

  // The draft is only checked against the baseline. It is never mounted in the N5 catalog.
  const after = loadN5StudyCurriculum(currentCatalog, directory);
  assert.deepEqual(after, before);
  const n5Units = new Map(after.units.map((unit) => [unit.id, unit]));
  assert.equal(n5Units.size, 1327);
  for (const { id } of draft.points) assert.equal(n5Units.has(id), false);
  const n5MaterialIds = new Set(currentCatalog.materials.map(({ id }) => id));
  for (const { id } of draft.materials) assert.equal(n5MaterialIds.has(id), false);
  const tomorrow = n5Units.get("w.明日.1");
  assert.equal(tomorrow?.reading, "あした");
  assert.deepEqual(tomorrow?.questions.find(({ dimension }) => dimension === "读音")?.accepted, ["あした"]);
  assert.deepEqual(n5Units.get("w.開く.1")?.questions.find(({ dimension }) =>
    dimension === "读音")?.accepted, ["あく"]);
});
