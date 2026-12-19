import assert from "node:assert/strict";
import test from "node:test";
import { consonantHint, wordHint } from "../src/server/consonant-hint.ts";

test("词汇提示保留拗音、促音和拨音，只显示小写辅音", () => {
  for (const [reading, expected] of Object.entries({
    かぞく: "kzk", かてい: "kt", としょかん: "tshkn", がっこう: "gkk", きょねん: "kynn", スーパー: "sp", まんいち: "mnch",
  })) assert.equal(consonantHint(reading), expected);
  for (const reading of ["いえ", "あおい", "家庭", "a", "", undefined]) assert.equal(consonantHint(reading), undefined);
});

test("仅当词卡与目标答案一致时使用主读音", () => {
  const card = { kind: "vocabulary" as const, id: "w", title: "家庭", reading: "かてい",
    explanation: "", examples: [], prerequisites: [] };
  assert.equal(wordHint(card, ["家庭"]), "kt");
  assert.equal(wordHint(card, ["家族"]), undefined);
  assert.equal(wordHint({ ...card, kind: "grammar" }, ["家庭"]), undefined);
  assert.equal(wordHint(undefined, ["家庭"]), undefined);
});
