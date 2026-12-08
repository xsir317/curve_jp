import assert from "node:assert/strict";
import { test } from "node:test";
import { mixStudyQuestions, splitStudyGroups } from "../src/server/study-groups.ts";

test("学习分组围绕五项分配且保留原教学顺序，短组可用", () => {
  for (const [count, sizes] of [[0, []], [1, [1]], [2, [2]], [5, [5]], [7, [4, 3]], [11, [6, 5]], [14, [5, 5, 4]]] as const) {
    const items = Array.from({ length: count }, (_, index) => index);
    const groups = splitStudyGroups(items);
    assert.deepEqual(groups.map(({ length }) => length), sizes);
    assert.deepEqual(groups.flat(), items);
  }
});

test("考查避免紧接同目标，保留每个目标的考查顺序和题目", () => {
  const items = ["a-reading", "a-listening", "b-reading", "b-listening", "c-reading", "c-listening"];
  const questions = mixStudyQuestions(items, (id) => id[0], (id) => Number(id.endsWith("reading")), "c");
  assert.notEqual(questions[0][0], "c");
  assert.deepEqual(questions.toSorted(), items.toSorted());
  for (const key of ["a", "b", "c"]) {
    assert.ok(questions.indexOf(`${key}-listening`) < questions.indexOf(`${key}-reading`));
  }
  assert.ok(questions.every((id, index) => index === 0 || questions[index - 1][0] !== id[0]));
  assert.deepEqual(mixStudyQuestions(["single"], () => "a", undefined, "a"), ["single"]);
});
