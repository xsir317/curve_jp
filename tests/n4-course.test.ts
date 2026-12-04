import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { compileN4Course, readN4StudyAudio, readN4CourseOutline } from "../tools/build-n4-course.ts";

const outline = `## N4-M01 动作与状态

| 课次 | 标题 | 词汇 | 语法 | 辨析 | 场景 |
| --- | --- | --- | --- | --- | --- |
| n4-m01-l01 | 准备 | V008, V013 | te-oku | — | |
| n4-m01-l02 | 对话 | V032 | | GC01 | N4-M01 |
`;

test("N4 Markdown 编课表保留顺序、编号及空单元格", () => {
  assert.deepEqual(readN4CourseOutline(outline), [{
    id: "N4-M01", title: "动作与状态", lessons: [
      { id: "n4-m01-l01", title: "准备", owners: ["V008", "V013", "te-oku"] },
      { id: "n4-m01-l02", title: "对话", owners: ["V032", "GC01", "N4-M01"] },
    ],
  }]);
  assert.throws(() => readN4CourseOutline(outline.replace("l02", "l03")), /课次.*n4-m01-l02/u);
  assert.throws(() => readN4CourseOutline(outline.replace("V032", "V032, GC01")), /词汇.*GC01/u);
});

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const draft = (name: string) => source(`docs/content-staging/n4/draft/${name}.md`);

test("N4 所有已审教学素材与判分键在可重建课程中各有位置", () => {
  const course = compileN4Course({
    lessons: source("content/n4/lessons.md"), questions: source("content/n4/questions.md"),
    vocabulary: draft("vocabulary"), grammar: draft("grammar"), materials: draft("materials"),
    sample: source("docs/content-staging/n4/draft/teaching-cards.json"),
  });
  assert.deepEqual(course.modules.map(({ id }) => id), ["N4-M01", "N4-M02", "N4-M03", "N4-M04", "N4-M05", "N4-M06", "N4-M07"]);
  const lessons = course.modules.flatMap(({ lessons }) => lessons);
  const cards = lessons.flatMap(({ cards }) => cards);
  const questions = lessons.flatMap(({ questions }) => questions);
  const counts = Object.fromEntries(["vocabulary", "grammar", "contrast", "scene"].map((kind) =>
    [kind, cards.filter((card) => card.kind === kind).length]));
  assert.deepEqual(counts, { vocabulary: 630, grammar: 102, contrast: 8, scene: 7 });
  assert.equal(new Set(cards.flatMap(({ audio, examples }) => [audio, ...examples.map(({ audio }) => audio)]).filter(Boolean)).size, 1406);
  for (const card of cards) assert.ok(questions.some(({ cardId }) => cardId === card.id), card.id);
  assert.equal(questions.filter(({ cardId }) => /^card.n4.n4-m/u.test(cardId)).length, 14);
  assert.ok(questions.some(({ item, accepted }) => item === "req.w.明日.1.formal-reading" && accepted.includes("あす") && !accepted.includes("あした")));
  assert.ok(questions.some(({ item, dimension }) => item === "w.くれる.1" && dimension === "知义"));
  assert.ok(questions.some(({ accepted }) => accepted.includes("食べてみる") && accepted.includes("たべてみる")));
  assert.ok(questions.some(({ accepted }) => accepted.includes("お茶を買っておきます") && accepted.includes("かっておきます")));
});

test("将课程绑定到定稿录音包并逐一校验录音字节", {
  skip: !process.env.CURVE_N4_MEDIA_CHECK_DIR && "需恢复 N4 已审录音包并设置 CURVE_N4_MEDIA_CHECK_DIR",
}, () => {
  const course = compileN4Course({
    lessons: source("content/n4/lessons.md"), questions: source("content/n4/questions.md"),
    vocabulary: draft("vocabulary"), grammar: draft("grammar"), materials: draft("materials"),
    sample: source("docs/content-staging/n4/draft/teaching-cards.json"),
  });
  const bindings = readN4StudyAudio(process.env.CURVE_N4_MEDIA_CHECK_DIR!, course.references);
  assert.equal(Object.keys(bindings).length, 1406);
  assert.equal(new Set(Object.values(bindings)).size, 1401);
});
