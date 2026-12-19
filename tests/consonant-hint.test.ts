import assert from "node:assert/strict";
import test from "node:test";
import { consonantHint, wordHint } from "../src/server/consonant-hint.ts";

test("词汇提示保留拗音、促音和拨音，辅音使用小写", () => {
  for (const [reading, expected] of Object.entries({
    かぞく: "kzk", かてい: "kt", としょかん: "tshkn", がっこう: "gkk", きょねん: "kynn", スーパー: "sp", まんいち: "mnch",
  })) assert.equal(consonantHint(reading), expected);
  for (const reading of ["いえ", "あおい", "家庭", "a", "", undefined]) assert.equal(consonantHint(reading), undefined);
});

test("罗马字首字母是元音时保留它，词中和词尾元音仍省略", () => {
  for (const [reading, expected] of Object.entries({
    みせ: "ms", おみせ: "oms", おちゃ: "och", おべんとう: "obnt", ふろ: "fr", おふろ: "ofr",
    そこ: "sk", あそこ: "ask", アイス: "as", いぬ: "in", うみ: "um", えき: "ek", おとこ: "otk",
  })) assert.equal(consonantHint(reading), expected, reading);
});

test("仅当词卡与目标答案一致时使用主读音", () => {
  const card = { kind: "vocabulary" as const, id: "w", title: "家庭", reading: "かてい",
    explanation: "", examples: [], prerequisites: [] };
  assert.equal(wordHint(card, ["家庭"]), "kt");
  assert.equal(wordHint(card, ["家族"]), undefined);
  assert.equal(wordHint({ ...card, kind: "grammar" }, ["家庭"]), undefined);
  assert.equal(wordHint(undefined, ["家庭"]), undefined);
});
