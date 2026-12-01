import assert from "node:assert/strict";
import { test } from "node:test";
import { checkContentReferences, loadContent } from "../src/content/load.ts";
import { studyContentForScope } from "../src/content/release-scope.ts";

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
