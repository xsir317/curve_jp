import assert from "node:assert/strict";
import test from "node:test";
import { isFormalReviewQuestionEligible, selectFormalReviewChoices } from "../src/domain/formal-review-evidence.ts";

test("excludes direct kanji-to-Chinese glossary questions from formal review", () => {
  assert.equal(isFormalReviewQuestionEligible({
    kind: "choice",
    dimension: "知义",
    prompt: "「時期（じき）」在本课学的是哪一个意思？",
  }), false);
  assert.equal(isFormalReviewQuestionEligible({
    kind: "choice",
    dimension: "知义",
    prompt: "「引き上げる（ひきあげる）」在本课学的是哪一个意思？",
  }), false);
});

test("keeps kana-only glossary questions and contextual knowledge checks eligible", () => {
  assert.equal(isFormalReviewQuestionEligible({
    kind: "choice",
    dimension: "知义",
    prompt: "「すっかり（すっかり）」在本课学的是哪一个意思？",
  }), true);
  assert.equal(isFormalReviewQuestionEligible({
    kind: "choice",
    dimension: "知义",
    prompt: "「じき」はどういう意味ですか？ 適切な説明を選んでください。",
  }), true);
  assert.equal(isFormalReviewQuestionEligible({
    kind: "choice",
    dimension: "理解",
    prompt: "这里的「進学の時期」用到了哪个意思？",
  }), true);
});

test("keeps direct kanji reading practice eligible", () => {
  assert.equal(isFormalReviewQuestionEligible({
    kind: "reading",
    dimension: "读音",
    prompt: "「時期」在这个义项中的假名读音是什么？\n时期",
  }), true);
});

test("takes a new set of three distractors and keeps exactly one correct choice", () => {
  const question = {
    kind: "choice", accepted: ["时期"], options: ["阶段", "时期", "时刻", "场合"],
    distractors: ["阶段", "时刻", "场合", "转折点", "跨度", "时机"],
  };
  assert.deepEqual(selectFormalReviewChoices(question, () => 0), ["时期", "阶段", "时刻", "场合"]);
  assert.deepEqual(selectFormalReviewChoices(question, (length) => length - 1), ["时期", "时机", "跨度", "转折点"]);
  assert.deepEqual(question.options, ["阶段", "时期", "时刻", "场合"]);
  assert.deepEqual(selectFormalReviewChoices({ ...question, distractors: undefined }, () => 0), question.options);
});
