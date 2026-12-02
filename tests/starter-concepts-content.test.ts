import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { checkContentReferences, loadContent } from "../src/content/load.ts";
import { studyContentForScope } from "../src/content/release-scope.ts";
import { ExplanationSchema, KnowledgePointSchema, MaterialSchema, StarterConceptLessonSchema, StarterLessonSchema } from "../src/domain/content.ts";
import continuation from "../content/n5-starter-continuation.json" with { type: "json" };

test("起步概念从已学对话引出，默认发布范围不开放", () => {
  const catalog = loadContent();
  const trial = studyContentForScope(catalog, "trial");
  const overview = trial.starterConcepts.find(({ concept }) => concept.id === "c.助詞の読み");
  assert.ok(overview, "应加载起步助词概念");
  assert.equal(overview.concept.trigger.mode, "at_first");
  assert.ok(overview.lessons.includes("starter.01"));
  assert.ok(overview.body.examples.includes("s.starter.01.a"));
  assert.ok(overview.checks[0].options[overview.checks[0].answer].includes("wa"));
  const demonstratives = trial.starterConcepts.find(({ concept }) => concept.id === "c.こそあど");
  assert.deepEqual(demonstratives?.concept.trigger, { mode: "after_examples", min_mastered: 2 });
  assert.deepEqual(studyContentForScope(catalog, "published").starterConcepts, []);
});

test("起步概念的例子和门槛须在开放课次内可达，题目引用须一致", () => {
  const catalog = loadContent();
  const [first, ...rest] = catalog.starterConcepts;
  const validate = (card: typeof first) => checkContentReferences({ ...catalog, starterConcepts: [card, ...rest] });
  assert.throws(() => validate({ ...first, lessons: ["starter.missing"] }), /找不到起步课/);
  assert.throws(() => validate({ ...first, body: { ...first.body, examples: ["s.missing"] } }), /找不到语料/);
  assert.throws(() => validate({ ...first, body: { ...first.body, examples: ["s.starter.03.a"] } }), /例句.*尚未学习/);
  const substitution = { ...first.body, examples: ["s.starter.01.practice"] };
  assert.throws(() => validate({ ...first, body: substitution }), /例句.*尚未学习/);
  assert.doesNotThrow(() => validate({ ...first, body: substitution, lessons: ["starter.02"] }));
  assert.throws(() => validate({ ...first, concept: { ...first.concept, applies_to: ["g.を.対象"] } }), /适用.*尚未学习/);
  assert.throws(() => validate({ ...first, concept: { ...first.concept, trigger: { mode: "after_examples", min_mastered: 3 } } }), /门槛不可达到/);
  assert.throws(() => validate({ ...first, concept: {
    ...first.concept, applies_to: ["g.です.名詞"], trigger: { mode: "after_examples", min_mastered: 1 },
  } }), /门槛不可达到/);
  assert.throws(() => validate({ ...first, concept: { ...first.concept, check: [] } }), /理解题/);
  assert.throws(() => checkContentReferences({ ...catalog, starterConcepts: [first, first] }), /重复的概念/);
});

test("续编起步课的七张概念卡复用已经学过的录音例句并有可达门槛", () => {
  const base = loadContent();
  const staged: unknown = JSON.parse(readFileSync(new URL("../content/n5-starter-concepts.json", import.meta.url), "utf8"));
  const concepts = StarterConceptLessonSchema.array().parse(staged);
  const materials = continuation.materials.map(({ audioMaterialId, ...material }) =>
    ({ ...material, audio: `audio/n5/${audioMaterialId}.mp3` }));
  const catalog = {
    ...base,
    knowledgePoints: [...base.knowledgePoints, ...KnowledgePointSchema.array().parse(continuation.knowledgePoints)],
    explanations: [...base.explanations, ...ExplanationSchema.array().parse(continuation.explanations)],
    materials: [...base.materials, ...MaterialSchema.array().parse(materials)],
    starterLessons: [...base.starterLessons, ...StarterLessonSchema.array().parse(continuation.starterLessons)],
    starterConcepts: [...base.starterConcepts, ...concepts],
  };
  checkContentReferences(catalog);
  const mounted = studyContentForScope(catalog, "trial");
  const expected = [
    ["c.拍", "starter.08", 2],
    ["c.主題と主語", "starter.12", 3],
    ["c.場所と移動", "starter.25", 3],
    ["c.丁寧な文末", "starter.07", 3],
    ["c.時間のに", "starter.23", 3],
    ["c.助数詞", "starter.24", 3],
    ["c.日付と日数", "starter.34", 3],
  ] as const;
  for (const [id, firstLesson, minMastered] of expected) {
    const card = mounted.starterConcepts.find(({ concept }) => concept.id === id);
    assert.ok(card);
    assert.deepEqual(card.concept.trigger, { mode: "after_examples", min_mastered: minMastered });
    assert.deepEqual(card.lessons, [firstLesson]);
    assert.ok(card.body.examples.every((example) => mounted.materials.some(({ id, audio }) => id === example && audio)));
  }
  const dates = mounted.starterConcepts.find(({ concept }) => concept.id === "c.日付と日数")!;
  assert.ok(dates.concept.applies_to.includes("w.一日.1") && dates.concept.applies_to.includes("w.一日.2"));
  const examples = dates.body.examples.map((id) => mounted.materials.find((material) => material.id === id)!);
  assert.ok(examples.some(({ reading }) => reading.includes("いちにち")));
  assert.ok(examples.some(({ reading }) => reading.includes("ついたち")));
});

test("起步课的语法接续题可填回已经复核的本课对话", () => {
  const expected = new Map([
    ["starter.04", ["g.です.名詞"]],
    ["starter.05", ["g.に.存在場所"]],
    ["starter.07", ["g.に.目的地", "g.で.場所", "g.n5.mashita"]],
    ["starter.10", ["g.から.起点"]],
    ["starter.12", ["g.も.追加"]],
    ["starter.18", ["g.が.主語"]],
    ["starter.25", ["g.へ.方向", "g.で.手段", "g.まで.終点"]],
  ]);
  const lessons = StarterLessonSchema.array().parse(continuation.starterLessons);
  for (const [lessonId, itemIds] of expected) {
    const lesson = lessons.find(({ id }) => id === lessonId)!;
    assert.deepEqual(lesson.grammarReview?.map(({ item }) => item), itemIds);
    for (const exercise of lesson.grammarReview!) {
      assert.ok(exercise.dimension === "接续");
      const sourceText = exercise.prompt.replace("（　）", exercise.answer);
      assert.ok(continuation.materials.some(({ id, text, items }) =>
        lesson.dialogue.includes(id) && items.includes(exercise.item) && text.includes(sourceText)));
    }
  }
});
