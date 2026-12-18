import assert from "node:assert/strict";
import test from "node:test";
import { buildFullN3Content, buildN3Content, readFullN3Sources, readN3Sources } from "../tools/build-n3-course.ts";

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
