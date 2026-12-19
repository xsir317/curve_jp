import assert from "node:assert/strict";
import test from "node:test";
import { reviewedQuestions } from "../tools/reviewed-questions.ts";
import { buildFullN3Content, buildN3Content, readFullN3Sources, readN3Sources } from "../tools/build-n3-course.ts";
import { readN3Words } from "../tools/n3-course-sources.ts";

test("全量 N3 原样保留首批课程，并为余下词汇和汉字读音编课", () => {
  const first = buildN3Content(readN3Sources());
  const sources = readFullN3Sources();
  const { course, batch } = buildFullN3Content(sources);
  assert.deepEqual(course.modules.slice(0, 8), first.course.modules);
  assert.equal(course.modules.length, 41);
  assert.equal(new Set(course.modules.map(({ id }) => id)).size, course.modules.length);
  assert.deepEqual(course.modules.flatMap(({ id }, index) => id.startsWith("N3-K")
    ? [[course.modules[index - 1].id, id]] : []), [
    ["N3-V04", "N3-K01"], ["N3-V10", "N3-K02"], ["N3-V16", "N3-K03"], ["N3-V22", "N3-K04"], ["N3-V28", "N3-K05"],
  ]);

  const addedLessons = course.modules.slice(8).flatMap(({ lessons }) => lessons);
  assert.equal(new Set(addedLessons.map(({ id }) => id)).size, addedLessons.length);
  assert.ok(addedLessons.every(({ cards }) => cards.length >= 8 && cards.length <= 12));
  const cards = addedLessons.flatMap(({ cards }) => cards);
  const questions = addedLessons.flatMap(({ questions }) => questions);
  assert.equal(cards.length, 1860);
  assert.equal(new Set(cards.map(({ id }) => id)).size, cards.length);
  const byId = new Map(cards.map((card) => [card.id, card]));
  const questionCards = new Set(questions.map(({ cardId }) => cardId));
  assert.equal(questionCards.size, cards.length);
  for (const word of sources.additionalWords) {
    assert.equal(byId.get(`card.n3.${word.owner}`)?.title, word.title);
  }

  const kanji = cards.filter(({ kind }) => kind === "kanji");
  assert.equal(kanji.length, 387);
  for (const item of sources.kanji) {
    const card = kanji.find(({ title, reading }) => title === item.glyph && reading === item.reading);
    assert.ok(card);
    assert.equal(card.examples[0].text, item.example.form);
    assert.deepEqual(card.pointIds, [item.n5PointId ?? `kr.${item.glyph}.${item.reading}`]);
    const question = questions.find(({ cardId }) => cardId === card.id);
    assert.ok(question);
    assert.equal(question.kind, "reading");
    assert.equal(question.dimension, "读音");
    assert.ok(question.prompt.includes(item.example.form));
    assert.deepEqual(question.accepted, [item.reading]);
  }
  assert.match(questions.find(({ item }) => item === "kr.昨.さく")?.prompt ?? "", /いっ＿ねん/u);

  assert.deepEqual(byId.get("card.n3.9d47958486")?.pointIds, ["w.何.1"]);
  assert.deepEqual(byId.get("card.n3.f671b4241c")?.pointIds, ["w.n3.f671b4241c"]);
  assert.deepEqual(byId.get("card.n3.140d8ab306")?.pointIds, ["g.n5.te-wa-ikenai"]);
  assert.deepEqual(byId.get("card.n3.a3e1ac6ec4")?.pointIds, ["g.n4.ni-yoru-to"]);
  const oral = byId.get("card.n3.0f54df5fc1");
  assert.deepEqual(oral?.pointIds, ["w.言う.1"]);
  assert.equal(oral?.reading, "いう");
  const aliasQuestions = questions.filter(({ cardId }) => cardId === oral?.id);
  assert.equal(aliasQuestions.length, 1);
  assert.equal(aliasQuestions[0].kind, "choice");
  assert.equal(aliasQuestions[0].evidence, "weak");
  assert.match(aliasQuestions[0].prompt, /ゆう/u);
  assert.deepEqual(aliasQuestions[0].accepted, ["いう"]);

  const formalPoints = batch.records.filter(({ kind }) => kind === "point");
  assert.equal(new Set(formalPoints.map(({ id }) => id)).size, formalPoints.length);
  assert.equal(formalPoints.filter(({ id }) => id === "g.n4.ni-yoru-to").length, 1);
  const study = batch.records.find(({ kind }) => kind === "course");
  assert.deepEqual(study?.payload, { review: { status: "draft" }, content: course });
  const oralRecord = batch.records.find(({ id }) => id === oral?.id);
  const oralPayload = oralRecord?.payload as { review?: unknown } | undefined;
  assert.deepEqual(oralPayload?.review, {
    status: "draft",
    ...sources.additionalWords.find(({ owner }) => owner === "0f54df5fc1")?.source,
    candidateReading: "ゆう",
  });
});

test("N3 词汇先验证汉字词的读音，知义用目标假名或假名语境，部分重点词复用定稿例句做产出", () => {
  const sources = readFullN3Sources();
  const { course } = buildFullN3Content(sources);
  const questions = course.modules.flatMap(({ lessons }) => lessons.flatMap(({ questions }) => questions));
  const byCard = Map.groupBy(questions, ({ cardId }) => cardId);
  const words = [...readN3Words(sources.vocabulary), ...sources.additionalWords]
    .filter(({ owner }) => !["0f54df5fc1", "140d8ab306", "a3e1ac6ec4"].includes(owner));
  for (const word of words) {
    const practice = byCard.get(`card.n3.${word.owner}`)!;
    if (/\p{Script=Han}/u.test(word.title)) {
      assert.equal(practice[0].kind, "reading", word.title);
      assert.equal(practice[0].dimension, "读音", word.title);
      assert.ok(practice[0].accepted.includes(word.reading), word.title);
      const clue = practice[0].prompt.split("\n").slice(1).join("\n");
      assert.ok(practice[0].accepted.every((answer) => !clue.includes(answer)), word.title);
    }
    const meaning = practice.find(({ dimension }) => dimension === "知义");
    if (word.zhRelation === "同形同义") {
      assert.equal(meaning, undefined, word.title);
    } else if (meaning && reviewedQuestions.has(meaning.id)) {
      const draft = reviewedQuestions.get(meaning.id)!;
      assert.equal(meaning.prompt, draft.prompt);
      assert.deepEqual(meaning.options, draft.options);
      assert.deepEqual(meaning.accepted, draft.accepted);
      assert.equal(meaning.distractors, undefined);
    } else {
      assert.ok(
        meaning?.prompt === `「${word.reading}」在本课学的是哪一个意思？`
          || meaning?.prompt.endsWith(`\n文中的【${word.reading}】是什么意思？`),
        word.title,
      );
      assert.ok((meaning?.distractors?.length ?? 0) > 3, word.title);
      assert.ok(!meaning?.distractors?.includes(word.meaning), word.title);
      assert.equal(new Set(meaning?.distractors).size, meaning?.distractors?.length, word.title);
    }
    const production = practice.find(({ dimension }) => dimension === "产出");
    if (production) {
      assert.equal(word.importance, "high", word.title);
      assert.equal(production.kind, "text", word.title);
      assert.ok(production.prompt.includes("＿＿"), word.title);
      assert.ok(word.examples.some(({ meaning }) => production.prompt.includes(meaning)), word.title);
      assert.ok(production.accepted.every((answer) => !production.prompt.includes(answer)), word.title);
    }
  }
  const vocabularyCards = new Set(words.map(({ owner }) => `card.n3.${owner}`));
  assert.ok(questions.some(({ cardId, dimension }) => vocabularyCards.has(cardId) && dimension === "产出"));
  const period = questions.find(({ id }) => id === "n3-c18796bfd9-01");
  assert.deepEqual(period?.accepted, ["有起止范围的一段时间"]);
  assert.ok(period?.distractors?.every((option) => !option.includes("一段时间")));
});
