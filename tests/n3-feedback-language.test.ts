import assert from "node:assert/strict";
import { test } from "node:test";
import { buildFullN3Content, readFullN3Sources } from "../tools/build-n3-course.ts";

test("N3 词汇反馈用学员能理解的措辞保留义项、搭配和读法", () => {
  const { course } = buildFullN3Content(readFullN3Sources());
  const questions = course.modules.flatMap(({ lessons }) => lessons.flatMap(({ questions }) => questions));
  const offenders = questions.filter(({ feedback }) => /本卡|先教|此处指|此义(?:也)?写|这里读「/u.test(feedback));
  assert.deepEqual(offenders.map(({ id }) => id), []);

  const feedbackContains = (text: string) => questions.some(({ feedback }) => feedback.includes(text));
  assert.ok(feedbackContains("这里表示裁判用哨"));
  assert.ok(feedbackContains("本课用的是名词义"));
  assert.ok(feedbackContains("这里读作「にっぽん」，也可读「にほん」"));
  assert.ok(feedbackContains("本课练习「技能が上達する」"));
});
