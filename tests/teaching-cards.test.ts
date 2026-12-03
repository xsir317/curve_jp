import assert from "node:assert/strict";
import { test } from "node:test";
import type { ContentCatalog } from "../src/content/load.ts";
import type { KnowledgePoint } from "../src/domain/content.ts";
import { validateTeachingCards, type TeachingCardBatch } from "../src/content/teaching-cards.ts";

const tomorrow: Extract<KnowledgePoint, { type: "word" }> = {
  id: "w.明日.1", type: "word", form: "明日", reading: "あした", sense: "明天", levels: ["N5"],
  usage: [], corpus_freq: {}, zh_relation: "同形同义", relations: { prereq: [], confusable: [] },
  explanation_id: "exp.n5.tomorrow",
};
const before: Pick<ContentCatalog, "knowledgePoints" | "explanations" | "materials"> = {
  knowledgePoints: [tomorrow],
  explanations: [{ id: "exp.n5.tomorrow", body: "明天。", examples: ["s.n5.tomorrow"], contrasts: [] }],
  materials: [{
    id: "s.n5.tomorrow", kind: "sentence", text: "また明日。", reading: "またあした。", zh: "明天见。",
    items: ["w.明日.1"], domain: "日常", source: "curated", review: { status: "approved", reviewers: [] },
  }],
};

function draft(): TeachingCardBatch {
  return {
    schemaVersion: 1,
    points: [],
    explanations: [{ id: "exp.n4.tomorrow", body: "正式场合常见「あす」。", examples: ["s.n4.tomorrow"], contrasts: [] }],
    materials: [{
      id: "s.n4.tomorrow", kind: "sentence", text: "明日の朝、もう一度ご連絡します。",
      reading: "あすのあさ、もういちどごれんらくします。", zh: "明天早上我再和您联系。",
      items: ["w.明日.1"], domain: "日常", source: "curated", review: { status: "draft", reviewers: [] },
    }],
    exercises: [
      { id: "ex.n4.tomorrow.read", prompt: "写出「明日」的读音。", accepted: ["あした", "あす"] },
      { id: "ex.n4.tomorrow.register", prompt: "通知中较正式的读法是哪个？", options: ["あす", "あした"], accepted: ["あす"] },
    ],
    cards: [{
      id: "card.n4.tomorrow", pointId: "w.明日.1", level: "N4", mode: "extend", explanationId: "exp.n4.tomorrow",
      exampleIds: ["s.n4.tomorrow"], displayReadings: ["あす"], practice: [
        { dimension: "读音", exerciseIds: ["ex.n4.tomorrow.read"] },
        { dimension: "读音", exerciseIds: ["ex.n4.tomorrow.register"], requirementId: "req.w.明日.1.formal-reading" },
      ],
    }],
  };
}

test("分级教学卡引用同一义项可跨过级别，展示读法与判分各自保留", () => {
  const base = structuredClone(before);
  const batch = draft();
  batch.cards.push({
    id: "card.n2.tomorrow", pointId: "w.明日.1", level: "N2", mode: "review", explanationId: "exp.n5.tomorrow",
    exampleIds: ["s.n5.tomorrow"], practice: [
      { dimension: "读音", exerciseIds: ["ex.n4.tomorrow.register"], requirementId: "req.w.明日.1.formal-reading" },
    ],
  }, {
    id: "card.n1.tomorrow", pointId: "w.明日.1", level: "N1", mode: "review", explanationId: "exp.n4.tomorrow",
    exampleIds: ["s.n4.tomorrow"], practice: [{ dimension: "读音", exerciseIds: ["ex.n4.tomorrow.read"] }],
  });
  const validated = validateTeachingCards(batch, base);
  assert.deepEqual(validated.cards.map(({ level }) => level), ["N4", "N2", "N1"]);
  assert.deepEqual(validated.cards[0].displayReadings, ["あす"]);
  assert.deepEqual(validated.exercises[0].accepted, ["あした", "あす"]);
  assert.deepEqual(validated.cards[1].exampleIds, ["s.n5.tomorrow"]);
  assert.equal(validated.cards[1].practice[0].requirementId, validated.cards[0].practice[1].requirementId);
  assert.doesNotThrow(() => validateTeachingCards({ ...batch, cards: batch.cards.toReversed() }, base));
  assert.deepEqual(base, before);
});

test("练习可附题后解释，判分仍取决于接受答案", () => {
  const batch = draft();
  const feedback = "「あす」和「あした」都表示明天。这个场合用「あす」较郑重。";
  batch.exercises[1].feedback = feedback;
  const validated = validateTeachingCards(batch, before);
  assert.equal(validated.exercises[1].feedback, feedback);
  assert.deepEqual(validated.exercises[1].accepted, ["あす"]);
  batch.exercises[1].feedback = " \t";
  assert.throws(() => validateTeachingCards(batch, before), /feedback.*不可为空白/su);
});

test("独立考查要求编号包含所属义项和能力，跨级复习保留原身份", () => {
  const batch = draft();
  const [card] = batch.cards;
  for (const requirementId of [
    "requirement.tomorrow.formal",
    "req.w.開く.2.formal-reading",
    "req.w.明日.1.",
    "req.w.明日.1.2reading",
    "req.w.明日.1.formalReading",
    "req.w.明日.1.formal.reading",
    "req.w.明日.1.formal-reading\n",
  ]) {
    card.practice[1].requirementId = requirementId;
    assert.throws(() => validateTeachingCards(batch, before), /考查要求.*编号/u);
  }

  card.practice[1].requirementId = "req.w.明日.1.formal-reading2";
  const review = {
    ...card, id: "card.n2.tomorrow", level: "N2" as const, mode: "review" as const,
    practice: [{ ...card.practice[1], requirementId: "req.w.明日.1.different-reading" }],
  };
  batch.cards.push(review);
  assert.throws(() => validateTeachingCards(batch, before), /复习.*较初级.*考查要求/u);
  review.practice[0].requirementId = card.practice[1].requirementId;
  const validated = validateTeachingCards(batch, before);
  assert.equal(validated.cards[1].practice[0].requirementId, "req.w.明日.1.formal-reading2");
});

test("新增义项可只在一个级别有卡，卡须引用实际存在的知识点", () => {
  const batch = draft();
  batch.points.push({
    ...tomorrow, id: "w.開く.2", form: "開く", reading: "ひらく", sense: "翻开",
    levels: ["N3"], explanation_id: "exp.n3.open",
  });
  batch.explanations.push({ id: "exp.n3.open", body: "翻开书或其他有页的东西。", examples: [], contrasts: [] });
  batch.cards.push({
    id: "card.n3.open", pointId: "w.開く.2", level: "N3", mode: "introduce",
    explanationId: "exp.n3.open", exampleIds: [], practice: [],
  });
  assert.equal(validateTeachingCards(batch, before).cards[1].pointId, "w.開く.2");
  batch.cards[1].pointId = "w.開く.3";
  assert.throws(() => validateTeachingCards(batch, before), /知识点.*w\.開く\.3/u);
});

test("较高级别使用新引用，不覆盖既有知识点、讲解或语料", () => {
  const batch = draft();
  batch.points.push(before.knowledgePoints[0]);
  assert.throws(() => validateTeachingCards(batch, before), /重复.*知识点.*w\.明日\.1/u);
  batch.points = [];
  batch.explanations.push(before.explanations[0]);
  assert.throws(() => validateTeachingCards(batch, before), /重复.*讲解.*exp\.n5\.tomorrow/u);
  batch.explanations.pop();
  batch.materials.push(before.materials[0]);
  assert.throws(() => validateTeachingCards(batch, before), /重复.*语料.*s\.n5\.tomorrow/u);
});

test("同级同义项只能归一张教学卡，例句须显式引用并关联该义项", () => {
  const batch = draft();
  batch.cards.push({ ...batch.cards[0], id: "card.n4.tomorrow.second" });
  assert.throws(() => validateTeachingCards(batch, before), /重复.*同级教学卡/u);
  batch.cards.pop();
  batch.cards[0].exampleIds = ["s.n4.missing"];
  assert.throws(() => validateTeachingCards(batch, before), /语料.*s\.n4\.missing/u);
  batch.cards[0].exampleIds = [];
  assert.throws(() => validateTeachingCards(batch, before), /未列入本卡例句/u);
  batch.cards[0].exampleIds = ["s.n4.tomorrow"];
  batch.materials[0].items = ["w.開く.2"];
  batch.points.push({ ...before.knowledgePoints[0], id: "w.開く.2" });
  assert.throws(() => validateTeachingCards(batch, before), /未关联.*w\.明日\.1/u);
});

test("同一用法只安排一次首次引入，已在 N5 学过的知识点可以扩展", () => {
  const batch = draft();
  const [card] = batch.cards;
  card.mode = "introduce";
  assert.throws(() => validateTeachingCards(batch, before), /已在 N5 引入/u);

  const standalone = draft();
  standalone.points.push({ ...tomorrow, levels: ["N4"], explanation_id: "exp.n4.tomorrow" });
  standalone.cards[0].mode = "introduce";
  standalone.cards.push({ ...standalone.cards[0], id: "card.n2.tomorrow", level: "N2" });
  assert.throws(() => validateTeachingCards(standalone), /重复.*首次引入/u);
  standalone.cards[1].mode = "extend";
  assert.doesNotThrow(() => validateTeachingCards(standalone));
});

test("区分共享维度与独立要求，复习沿用基础维度，练习和判分引用均可验证", () => {
  const batch = draft();
  const card = batch.cards[0];
  card.mode = "review";
  assert.throws(() => validateTeachingCards(batch, before), /复习.*较初级.*考查要求/u);
  card.mode = "extend";
  batch.cards.push({ ...card, id: "card.n5.tomorrow", level: "N5", mode: "review", practice: [card.practice[1]] });
  assert.throws(() => validateTeachingCards(batch, before), /复习.*较初级.*考查要求/u);
  batch.cards.pop();
  card.practice.push({ dimension: "知义", exerciseIds: ["ex.n4.tomorrow.read"], requirementId: "req.w.明日.1.formal-reading" });
  assert.throws(() => validateTeachingCards(batch, before), /考查要求.*绑定.*不一致/u);
  card.practice.pop();
  card.practice.push({ ...card.practice[1] });
  assert.throws(() => validateTeachingCards(batch, before), /重复.*考查要求/u);
  card.practice.pop();
  card.practice.push({ dimension: "读音", exerciseIds: ["ex.n4.tomorrow.register"] });
  assert.throws(() => validateTeachingCards(batch, before), /重复.*共享维度/u);
  card.practice.pop();
  card.practice[0].dimension = "接续";
  assert.throws(() => validateTeachingCards(batch, before), /维度.*接续/u);
  card.practice[0].dimension = "读音";
  card.practice[0].exerciseIds = ["ex.n4.missing"];
  assert.throws(() => validateTeachingCards(batch, before), /练习.*ex\.n4\.missing/u);
  card.practice[0].exerciseIds = ["ex.n4.tomorrow.read"];
  batch.exercises[1].accepted = ["あした", "あす", "あしたのあさ"];
  assert.throws(() => validateTeachingCards(batch, before), /答案.*选项/u);
});
