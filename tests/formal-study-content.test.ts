import assert from "node:assert/strict";
import test from "node:test";
import { adaptLessonStudyCourse, adaptN5StudyCourse } from "../src/content/formal-study.ts";
import type { N5StudyUnit } from "../src/content/n5-study-curriculum.ts";
import { FormalStudyLevelSchema } from "../src/domain/formal-study.ts";
import type { N4Course } from "../src/domain/n4-study.ts";

const wordId = "v.fixture.lake";
const unit: N5StudyUnit = {
  id: wordId, title: "湖", type: "word", reading: "みずうみ", meaning: "湖泊", explanation: "淡水湖",
  audio: "audio/n5/w-lake.mp3", examples: [{ text: "湖を見る。", reading: "みずうみをみる。", translation: "看湖。" }],
  prerequisites: ["kana.mi"], requiresKatakana: true,
  questions: [
    { kind: "input", dimension: "读音", prompt: "湖怎么读？", hint: "填写假名", accepted: ["みずうみ"], answerMode: "kana" },
    { kind: "input", dimension: "知义", prompt: "みずうみ是什么意思？", accepted: ["湖泊"], answerMode: "exact" },
    { kind: "choice", dimension: "听辨", prompt: "选出所听单词的意思。", options: ["湖泊", "海岸"], accepted: ["湖泊"],
      answerMode: "exact", audio: "audio/n5/w-lake.mp3" },
  ],
};

const lessonCourse: N4Course = {
  version: "lesson-fixture-r1",
  modules: [{ id: "lesson-module", title: "第一个模块", lessons: [{
    id: "lesson-first", title: "第一个课次",
    cards: [{ id: "lake-card", kind: "vocabulary", title: "湖", explanation: "湖泊", pointIds: [wordId],
      examples: [{ text: "湖を見る。", reading: "みずうみをみる。", meaning: "看湖。", audio: "n4.example.lake" }] }],
    questions: [
      { id: "lake-reading", cardId: "lake-card", kind: "reading", prompt: "湖怎么读？", accepted: ["みずうみ"],
        feedback: "请写假名。", item: wordId, dimension: "读音" },
      { id: "lake-collocation", cardId: "lake-card", kind: "text", prompt: "补充搭配。", accepted: ["静かな"],
        feedback: "静かな湖", item: `${wordId}.collocation`, dimension: "产出", evidence: "weak",
        audioClips: [{ role: "A", audio: "n4.example.lake" }] },
    ],
  }, { id: "lesson-next", title: "第二个课次", cards: [], questions: [] }] }],
};

test("正式 N5 转换保留练习判法、音频、原课程顺序和先修", () => {
  const course = adaptN5StudyCourse([unit, { ...unit, id: "v.fixture.other", title: "海岸" }], "n5-fixture-r1");
  assert.equal(course.level, "N5");
  assert.equal(course.planning, "daily");
  const { cards, questions } = course.modules[0].lessons[0];
  assert.deepEqual(cards.map(({ id }) => id), [wordId, "v.fixture.other"]);
  assert.deepEqual(cards[0].pointIds, [wordId]);
  assert.deepEqual(cards[0].prerequisites, ["kana.mi"]);
  assert.equal(cards[0].requiresKatakana, true);
  assert.equal(cards[0].examples[0].meaning, unit.examples[0].translation);
  assert.deepEqual(questions.slice(0, 3).map(({ kind, answerMode }) => [kind, answerMode]), [
    ["reading", "kana"], ["text", "exact"], ["choice", "exact"],
  ]);
  assert.equal(questions[0].hint, "填写假名");
  assert.equal(questions[2].audio, unit.audio);
  assert.deepEqual(questions.slice(0, 3).map(({ level, contentVersion, item, estimatedSeconds }) =>
    [level, contentVersion, item, estimatedSeconds]), Array(3).fill(["N5", "n5-fixture-r1", wordId, 12]));
  assert.equal(new Set(questions.map(({ id }) => id)).size, questions.length);
});

test("按课编排的内容保留共享知识点、独立考查、课次顺序和审核录音版本", () => {
  const audio = { "n4.example.lake": "a".repeat(64) };
  const course = adaptLessonStudyCourse("N4", lessonCourse, audio);
  assert.equal(course.planning, "lessons");
  assert.deepEqual(course.audioVersions, audio);
  assert.deepEqual(course.modules[0].lessons.map(({ id }) => id), ["lesson-first", "lesson-next"]);
  const { cards, questions } = course.modules[0].lessons[0];
  assert.deepEqual(cards[0].pointIds, [wordId]);
  assert.deepEqual(cards[0].prerequisites, []);
  assert.deepEqual(questions.map(({ item, dimension, answerMode }) => [item, dimension, answerMode]), [
    [wordId, "读音", "kana"], [`${wordId}.collocation`, "产出", "japanese"],
  ]);
  assert.equal(questions[1].evidence, "weak");
  assert.deepEqual(questions[1].audioClips, [{ role: "A", audio: "n4.example.lake" }]);
  assert.equal(questions[0].contentVersion, "lesson-fixture-r1");
  assert.equal(questions[0].estimatedSeconds, 30);
});

test("N2 和 N1 样课可通过同一课程模型输入", () => {
  assert.deepEqual(FormalStudyLevelSchema.options, ["N5", "N4", "N3", "N2", "N1"]);
  for (const level of ["N2", "N1"] as const) {
    const course = adaptLessonStudyCourse(level, lessonCourse);
    assert.equal(course.level, level);
    assert.equal(course.modules[0].lessons[0].questions[0].level, level);
    assert.equal(course.modules[0].lessons[0].questions[0].item, wordId);
  }
});

test("正式课单字只兼容词卡中匹配当前题面的完整读音", () => {
  const source = lessonCourse.modules[0].lessons[0];
  const card = { ...source.cards[0], kind: "kanji" as const, title: "開", reading: "あ",
    examples: [{ text: "開く", reading: "あく", meaning: "打开" }, { text: "開ける", reading: "あける", meaning: "打开" }] };
  const questions = ["開ける", "開く", "開いた", "開店"].map(form => ({ ...source.questions[0],
    prompt: `「${form}」中的「開」读什么？只填写这个字在本词中的假名。`, accepted: ["あ"] }));
  const course = adaptLessonStudyCourse("N3", { version: "r", modules: [{ id: "m", title: "m",
    lessons: [{ ...source, cards: [card], questions }] }] });
  assert.deepEqual(course.modules[0].lessons[0].questions.map(q => q.wholeReading), ["あける", "あく", undefined, undefined]);
});
