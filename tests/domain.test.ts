import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ConceptSchema,
  ExplanationSchema,
  KnowledgePointSchema,
  MATERIAL_TYPES,
  MASTERY_DIMENSIONS_BY_TYPE,
  MaterialSchema,
} from "../src/domain/content.ts";
import {
  ConceptStateSchema,
  EventSchema,
  LearnerProfileSchema,
  MasterySchema,
} from "../src/domain/learner.ts";

const baseKnowledge = {
  levels: ["N5"],
  usage: [],
  corpus_freq: {},
  relations: { prereq: [], confusable: [] },
};

const word = {
  ...baseKnowledge,
  id: "w.勉強.1",
  type: "word",
  form: "勉強",
  reading: "べんきょう",
  pitch: 0,
  sense: "学习",
  levels: ["N5", "N4"],
  usage: ["通用", "样例阶段新增标签"],
  corpus_freq: { jlpt: 412, gaokao: null, school: 7 },
  zh_relation: "同形异义",
  zh_trap: "中文“勉强”意为不情愿，日语无此义。",
  relations: { prereq: [], composed_of: ["kr.強.キョウ"], confusable: ["w.習う.1"] },
  explanation_id: "exp.w.勉強.1",
};

const grammar = {
  ...baseKnowledge,
  id: "g.に.時間",
  type: "grammar",
  pattern: "[时间名词] + に",
  meaning: "表示动作发生的时间点",
  explanation_id: "exp.g.に.時間",
};

const material = {
  id: "s.1",
  kind: "sentence",
  text: "毎日、勉強します。",
  reading: "まいにち、べんきょうします。",
  zh: "每天学习。",
  audio: "audio/s.1.mp3",
  items: ["w.毎日.1", word.id, "g.ます.1"],
  domain: "日常",
  source: "generated",
  review: { status: "approved", reviewers: ["model-a", "model-b"] },
};

const concept = {
  id: "c.音読訓読",
  type: "concept",
  kind: "system",
  title: "音读和训读",
  body_id: "exp.c.音読訓読",
  levels: ["N5"],
  trigger: { mode: "after_examples", min_mastered: 3 },
  applies_to: ["type:kanji_reading", "tag:假名", word.id],
  check: ["q.c.音読訓読.1"],
};

const answer = {
  user: "u1",
  item: word.id,
  dim: "听辨",
  outcome: "fail",
  evidence: "strong",
  modality: "typed",
  context: material.id,
  ts: "2026-12-01T08:30:00Z",
};

test("知识点区分义项和用法，接受多级标签、开放用法和分来源词频", () => {
  const parsedWord = KnowledgePointSchema.parse(word);
  assert.equal(parsedWord.type, "word");
  assert.deepEqual(parsedWord, word);

  const secondSense = { ...word, id: "w.勉強.2", sense: "减价", explanation_id: "exp.w.勉強.2" };
  assert.deepEqual(KnowledgePointSchema.parse(secondSense), secondSense);
  assert.deepEqual(KnowledgePointSchema.parse(grammar), grammar);

  const destination = { ...grammar, id: "g.に.目的地", pattern: "[地点] + に", meaning: "表示移动的目的地" };
  assert.deepEqual(KnowledgePointSchema.parse(destination), destination);
});

test("文字阶段假名可以没有 JLPT 级别，汉字读音是独立知识点", () => {
  const kana = {
    ...baseKnowledge,
    id: "k.か",
    type: "kana",
    form: "か",
    reading: "ka",
    levels: [],
    audio: "audio/k.か.mp3",
    origin: "加",
    hint: "像拼音 ka，送气较轻。",
  };
  const kanjiReading = { ...baseKnowledge, id: "kr.強.キョウ", type: "kanji_reading", form: "強", reading: "キョウ" };
  assert.deepEqual(KnowledgePointSchema.parse(kana), kana);
  assert.deepEqual(KnowledgePointSchema.parse({ ...kana, id: "k.カ", form: "カ" }).type, "kana");
  assert.deepEqual(KnowledgePointSchema.parse(kanjiReading), kanjiReading);
});

test("拒绝无效级别、词频排名、中文对应关系和知识点上的学习目标", () => {
  const invalidFields = [
    { levels: ["N6"] },
    { levels: [] },
    { usage: [" "] },
    { corpus_freq: { jlpt: 0 } },
    { corpus_freq: { jlpt: -1 } },
    { corpus_freq: { jlpt: 1.5 } },
    { zh_relation: "未知" },
    { goals: ["jlpt"] },
  ];
  for (const fields of invalidFields) {
    assert.equal(KnowledgePointSchema.safeParse({ ...word, ...fields }).success, false, JSON.stringify(fields));
  }
  const { zh_trap: _trap, ...sameMeaning } = word;
  assert.equal(KnowledgePointSchema.safeParse({ ...sameMeaning, zh_relation: "同形同义" }).success, true);
});

test("假名、词汇、语法和汉字读音分别有已定的掌握维度", () => {
  assert.deepEqual(MASTERY_DIMENSIONS_BY_TYPE, {
    kana: ["认读", "听辨"],
    word: ["知义", "读音", "听辨", "产出"],
    grammar: ["理解", "接续", "产出"],
    kanji_reading: ["读音"],
  });
});

test("句子、短文和对话都记录知识点引用且保留审核信息", () => {
  assert.deepEqual(MATERIAL_TYPES, ["sentence", "passage", "dialogue"]);
  for (const kind of MATERIAL_TYPES) {
    const record = { ...material, kind };
    assert.deepEqual(MaterialSchema.parse(record), record);
  }
  assert.equal(MaterialSchema.safeParse({ ...material, items: [] }).success, false);
  assert.equal(MaterialSchema.safeParse({ ...material, items: [{ id: word.id }] }).success, false);
});

test("讲解保存正文、典型例句引用和易混点辨析", () => {
  const explanation = {
    id: word.explanation_id,
    body: "表示学习，也常用于说正在学某门课。",
    examples: [material.id],
    contrasts: [{ item: "w.習う.1", text: "習う常指向别人学习。" }],
  };
  assert.deepEqual(ExplanationSchema.parse(explanation), explanation);
  assert.equal(ExplanationSchema.safeParse({ ...explanation, examples: [material] }).success, false);
});

test("概念和知识点独立，区分先例后理和首次出现两种触发方式", () => {
  assert.deepEqual(ConceptSchema.parse(concept), concept);
  const pattern = { ...concept, kind: "pattern", check: [], trigger: { mode: "at_first" } };
  assert.deepEqual(ConceptSchema.parse(pattern), pattern);
  assert.equal(ConceptSchema.safeParse({ ...concept, kind: "pragmatic" }).success, true);
  assert.equal(ConceptSchema.safeParse({ ...concept, kind: "trivia", check: [] }).success, true);
  assert.equal(ConceptSchema.safeParse({ ...concept, kind: "trivia", check: ["q.c.1"] }).success, false);
  assert.equal(ConceptSchema.safeParse({ ...concept, trigger: { mode: "after_examples", min_mastered: 0 } }).success, false);
  assert.equal(ConceptSchema.safeParse({ ...concept, trigger: { mode: "after_examples" } }).success, false);
  assert.equal(ConceptSchema.safeParse({ ...concept, trigger: { mode: "at_first", min_mastered: 1 } }).success, false);
  assert.equal(KnowledgePointSchema.safeParse(concept).success, false);
});

test("事件保留示例中的作答和弱证据，独立题目可记录反应时间", () => {
  assert.deepEqual(EventSchema.parse(answer), answer);
  const weakHint = { ...answer, outcome: "hint", evidence: "weak" };
  assert.deepEqual(EventSchema.parse(weakHint), weakHint);

  const { context: _context, ...noContext } = answer;
  const kanaAnswer = { ...noContext, item: "k.か", dim: "认读", outcome: "pass", response_ms: 720 };
  assert.deepEqual(EventSchema.parse(kanaAnswer), kanaAnswer);
  assert.equal(EventSchema.safeParse({ ...answer, modality: "spoken" }).success, true);
  assert.equal(EventSchema.safeParse({ ...answer, dim: "趣味" }).success, false);
  assert.equal(EventSchema.safeParse({ ...answer, ts: "2026-12-01T08:30:00" }).success, false);
  assert.equal(EventSchema.safeParse({ ...answer, response_ms: -1 }).success, false);
});

test("完全掌握声明针对知识点，概念事件使用各自的引用", () => {
  const declaration = { kind: "declare_mastered", user: answer.user, item: word.id, ts: answer.ts };
  assert.deepEqual(EventSchema.parse(declaration), declaration);
  assert.equal(EventSchema.safeParse({ ...declaration, dim: "认读" }).success, false);

  const conceptRead = { kind: "concept_read", user: answer.user, concept: concept.id, ts: answer.ts };
  const conceptReshown = { ...conceptRead, kind: "concept_reshown" };
  assert.deepEqual(EventSchema.parse(conceptRead), conceptRead);
  assert.deepEqual(EventSchema.parse(conceptReshown), conceptReshown);
  assert.equal(EventSchema.safeParse({ ...conceptReshown, dim: "理解" }).success, false);

  const conceptState = { user: answer.user, concept: concept.id, status: "read" };
  assert.deepEqual(ConceptStateSchema.parse(conceptState), conceptState);
  assert.equal(ConceptStateSchema.safeParse({ ...conceptState, status: "unread" }).success, true);
  assert.equal(ConceptStateSchema.safeParse({ ...conceptState, status: "mastered" }).success, false);
});

test("掌握状态有用户、知识点、维度和 FSRS 数值，due 是有时区的具体时刻", () => {
  const mastery = { user: "u1", item: word.id, dim: "听辨", stability: 3.2, difficulty: 6.1, due: "2026-12-04T09:10:00.000Z" };
  assert.deepEqual(MasterySchema.parse(mastery), mastery);
  assert.equal(MasterySchema.safeParse({ ...mastery, dim: "已读" }).success, false);
  assert.equal(MasterySchema.safeParse({ ...mastery, stability: -1 }).success, false);
  assert.equal(MasterySchema.safeParse({ ...mastery, due: "2026-02-30" }).success, false);
  assert.equal(MasterySchema.safeParse({ ...mastery, due: "2026-12-04" }).success, false);
});

test("学习者资料可以同时选择多个既定目的并保存兴趣", () => {
  const profile = { user: "u1", goals: ["jlpt", "gaokao", "career", "life", "hobby"], domains: ["相扑", "料理"] };
  assert.deepEqual(LearnerProfileSchema.parse(profile), profile);
  assert.equal(LearnerProfileSchema.safeParse({ ...profile, goals: "jlpt" }).success, false);
  assert.equal(LearnerProfileSchema.safeParse({ ...profile, goals: ["other"] }).success, false);
  assert.equal(LearnerProfileSchema.safeParse({ ...profile, goals: ["jlpt", "jlpt"] }).success, false);
});
