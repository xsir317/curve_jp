import assert from "node:assert/strict";
import { test } from "node:test";
import { buildFullN3Content, readFullN3Sources } from "../tools/build-n3-course.ts";

const { course } = buildFullN3Content(readFullN3Sources());
const questions = course.modules.flatMap(({ lessons }) => lessons.flatMap(({ questions }) => questions));

test("N3 词汇反馈用学员能理解的措辞保留义项、搭配和读法", () => {
  const offenders = questions.filter(({ feedback }) =>
    /本卡|先教|此处指|此义(?:也)?写|这里读「|本课(?:用的是|练习|以)/u.test(feedback));
  assert.deepEqual(offenders.map(({ id }) => id), []);

  const feedbackContains = (text: string) => questions.some(({ feedback }) => feedback.includes(text));
  assert.ok(feedbackContains("这里表示裁判用哨"));
  assert.ok(feedbackContains("这里用作名词"));
  assert.ok(feedbackContains("这里读作「にっぽん」，也可读「にほん」"));
  assert.ok(feedbackContains("这里使用「技能が上達する」"));
});

test("N3 作答反馈直接说明搭配与语境，保留其他义项", () => {
  const byId = new Map(questions.map((question) => [question.id, question]));
  const feedback = (id: string) => byId.get(`n3-${id}-01`)!.feedback.split("\n")[0];

  assert.equal(feedback("e5ea476418"), "留下的记忆；这里用作名词");
  assert.equal(feedback("382bde5adf"), "限定对象或范围；这里使用「〜に限る」");
  assert.equal(feedback("b9f82a4617"), "无论怎样也；这里与否定形式搭配");
  assert.equal(feedback("fe228bbe40"), "一定、绝对；这里和表示禁止的说法搭配");
  assert.equal(feedback("2eb5b8f659"), "完全、全然；这里用来强调差别");
  assert.equal(feedback("4f949d1f9d"), "豆子（指食材）");
  assert.equal(feedback("19edd800f0"), "邀请某人出席");
  assert.equal(feedback("4f77e1d360"), "这里指终点；也可表示目标、球门或进球");
});
