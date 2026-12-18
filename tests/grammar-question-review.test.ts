import assert from "node:assert/strict";
import test from "node:test";
import { buildFullN3Content, buildN3Content, readFullN3Sources, readN3Sources } from "../tools/build-n3-course.ts";
import { readAdvancedCourseSources } from "../tools/advanced-course-sources.ts";

test("复核指出的拼接、失效反馈和多解选项已消除", () => {
  const byId = new Map((["N2", "N1"] as const).flatMap((level) => readAdvancedCourseSources(level)
    .flatMap(({ questions }) => questions.map((question) => [question.id, question] as const))));
  for (const [id, fragment] of [
    ["N2-M03-Q07", "这里的「合意」"], ["N2-M05-Q01", "哪类人"], ["N2-M08-Q11", "作者希望读者"],
    ["N1-M01-Q14", "残す"], ["N1-M02-Q02", "」「採否」"], ["N1-M03-Q09", "」「断片的」"],
    ["N1-M05-Q13", "这里「黒ずくめ」"], ["N1-M07-Q20", "提起「責任者」"],
  ]) assert.ok(!byId.get(id)!.prompt.includes(fragment), id);
  for (const [id, fragment] of [["N1-M01-Q04", "ようやく"], ["N1-M06-Q07", "ようやく"], ["N1-M05-Q10", "ただ"]]) {
    assert.ok(!byId.get(id)!.feedback.includes(fragment), id);
  }
  assert.match(byId.get("N1-M02-Q57")!.prompt, /同意已取得时可以公开/u);
});

test("N3 复习反馈中的语法题用同一场景区分目标关系", () => {
  const { course } = buildN3Content(readN3Sources());
  const questions = new Map(course.modules[0].lessons.slice(0, 3)
    .flatMap(({ questions }) => questions.map((question) => [question.id, question] as const)));
  const beforeRain = questions.get("n3-uchi-ni-01");
  assert.ok(beforeRain?.options?.every((option) => option.includes("还没下雨")));
  assert.match(beforeRain?.accepted[0] ?? "", /趁还没下雨/u);
  const withResidents = questions.get("n3-to-tomo-ni-together-01");
  assert.ok(withResidents?.options?.every((option) => option.includes("当地居民")));
  assert.match(withResidents?.accepted[0] ?? "", /和当地居民一起/u);
});

test("N3 增补课的两个语法复现题围绕同一动作或消息区分用法", () => {
  const { course } = buildFullN3Content(readFullN3Sources());
  const questions = new Map(course.modules.flatMap(({ lessons }) => lessons
    .flatMap(({ questions }) => questions.map((question) => [question.id, question] as const))));
  for (const [id, sharedTopic] of [["n3-140d8ab306-01", "触摸"], ["n3-a3e1ac6ec4-01", "天气预报"]] as const) {
    const question = questions.get(id);
    assert.equal(question?.evidence, "weak");
    assert.ok(question?.options?.every((option) => option.includes(sharedTopic)), id);
  }
});
