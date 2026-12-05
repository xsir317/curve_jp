import assert from "node:assert/strict";
import test from "node:test";
import { buildFullN3Content, readFullN3Sources } from "../tools/build-n3-course.ts";
import { readN3Words } from "../tools/n3-course-sources.ts";

const sources = readFullN3Sources();
const { course } = buildFullN3Content(sources);
const lessons = course.modules.flatMap(({ lessons }) => lessons);
const cards = lessons.flatMap(({ cards }) => cards);
const questions = lessons.flatMap(({ questions }) => questions);

for (const { sourceId, expectedReading, scope } of [
  { sourceId: "7adaa6336c", expectedReading: "た", scope: /别的、其他[^\n]*他国/u },
  { sourceId: "26e15c1ade", expectedReading: "おん", scope: /声音[^\n]*発音[^\n]*高音/u },
  { sourceId: "b115c24eac", expectedReading: "にち", scope: /表示日期[^\n]*六月十一日/u },
]) {
  test(`N3 复核后的 ${sourceId} 读音题给出搭配或日期线索`, () => {
    const question = questions.find(({ id }) => id === `n3-${sourceId}-02`);
    assert.ok(question);
    assert.equal(question.dimension, "读音");
    assert.deepEqual(question.accepted, [expectedReading]);
    assert.match(question.prompt, scope);
    assert.ok(!question.prompt.includes(expectedReading));
  });
}

test("他（た）的例句朗读和词卡搭配对应音读", () => {
  const card = cards.find(({ id }) => id === "card.n3.7adaa6336c");
  assert.equal(card?.reading, "た");
  assert.ok(card?.examples.some(({ text, reading }) => text.includes("他国") && reading.startsWith("たこく")));
  assert.ok(card?.examples.every(({ text }) => !text.includes("他の方法")));
});

test("誠に的本地来源编号用于出题，保留既有词卡和知识点编号", () => {
  const word = readN3Words(sources.vocabulary).find(({ title }) => title === "誠に");
  assert.equal(word?.owner, "n3-local-makoto");
  assert.match(sources.vocabulary.split("\n").find((line) => line.includes("| 誠に |")) ?? "",
    /\| `66f0a4d12b`（本地增补） \| 誠に \| まことに \|/u);
  assert.deepEqual(cards.find(({ id }) => id === "card.n3.n3-local-makoto")?.pointIds, ["w.n3.n3-local-makoto"]);
  assert.deepEqual(questions.filter(({ cardId }) => cardId === "card.n3.n3-local-makoto")
    .map(({ id, item, dimension }) => [id, item, dimension]), [
    ["n3-66f0a4d12b-02", "w.n3.n3-local-makoto", "读音"],
    ["n3-66f0a4d12b-01", "w.n3.n3-local-makoto", "知义"],
  ]);
});
