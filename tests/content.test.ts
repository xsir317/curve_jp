import assert from "node:assert/strict";
import { test } from "node:test";
import { checkContentReferences, loadContent } from "../src/content/load.ts";

test("仓库里的假名覆盖两套现代五十音，N5 草稿可被数据层读取", () => {
  const catalog = loadContent();
  const kana = catalog.knowledgePoints.filter((item) => item.type === "kana");
  const hiragana = [..."あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわをんがぎぐげござじずぜぞだぢづでどばびぶべぼぱぴぷぺぽ"];
  const katakana = hiragana.map((form) => String.fromCharCode(form.charCodeAt(0) + 0x60));
  assert.deepEqual(new Set(kana.map(({ form }) => form)), new Set([...hiragana, ...katakana]));
  assert.equal(kana.length, hiragana.length + katakana.length);

  const words = catalog.knowledgePoints.filter((item) => item.type === "word");
  assert.ok(new Set(words.map(({ form }) => form)).size >= 50);
  assert.ok(words.filter(({ form }) => form === "聞く").length >= 2);
  assert.ok(catalog.knowledgePoints.filter((item) => item.type === "grammar").length >= 5);
  assert.ok(catalog.vocabularySkeleton.length >= 650);
  assert.ok(catalog.vocabularySkeleton.every(({ levels }) => levels.length === 1 && levels[0] === "N5"));
  assert.ok(catalog.materials.length >= 55);
});

test("同一份内容禁止重复标识和悬空引用", () => {
  const catalog = loadContent();
  const [firstItem] = catalog.knowledgePoints;
  assert.throws(
    () => checkContentReferences({ ...catalog, knowledgePoints: [...catalog.knowledgePoints, firstItem] }),
    /重复的知识点/,
  );

  const [firstMaterial, ...otherMaterials] = catalog.materials;
  const invalidMaterial = { ...firstMaterial, items: [...firstMaterial.items, "w.missing.1"] };
  assert.throws(
    () => checkContentReferences({ ...catalog, materials: [invalidMaterial, ...otherMaterials] }),
    /找不到知识点 w\.missing\.1/,
  );

  const [firstExplanation, ...otherExplanations] = catalog.explanations;
  const invalidExplanation = { ...firstExplanation, examples: ["s.missing"] };
  assert.throws(
    () => checkContentReferences({ ...catalog, explanations: [invalidExplanation, ...otherExplanations] }),
    /找不到语料 s\.missing/,
  );
});

test("掌握前置关系可分层且拒绝自引用和多节点循环", () => {
  const catalog = loadContent();
  const [first, second, third] = catalog.knowledgePoints;
  const withPrereqs = (prereqs: string[][]) => ({
    ...catalog,
    knowledgePoints: catalog.knowledgePoints.map((item, index) => index < prereqs.length
      ? { ...item, relations: { ...item.relations, prereq: prereqs[index] } } : item),
  });
  assert.doesNotThrow(() => checkContentReferences(withPrereqs([[second.id, third.id], [third.id], []])));
  assert.throws(() => checkContentReferences(withPrereqs([[first.id]])), /前置关系存在循环/);
  assert.throws(() => checkContentReferences(withPrereqs([[second.id], [third.id], [first.id]])), /前置关系存在循环/);
});

test("词汇音频清单保留可复用录音并验证绑定的词义、词形和读音", () => {
  const catalog = loadContent();
  assert.ok(catalog.vocabularyAudio.some(({ items }) => items.length === 0));
  const linked = catalog.vocabularyAudio.find(({ items }) => items.includes("w.聞く.1"));
  assert.ok(linked);
  assert.deepEqual(linked.items, ["w.聞く.1", "w.聞く.2"]);
  const withRecording = (overrides: Partial<typeof linked>) => ({
    ...catalog,
    vocabularyAudio: catalog.vocabularyAudio.map((entry) => entry === linked ? { ...entry, ...overrides } : entry),
  });
  assert.throws(() => checkContentReferences(withRecording({ reading: "きこ" })), /词汇音频.*读音/);
  assert.throws(() => checkContentReferences(withRecording({ items: ["w.missing.1"] })), /找不到词汇 w\.missing\.1/);
  assert.throws(() => checkContentReferences(withRecording({ items: [...linked.items, linked.items[0]] })), /重复的词汇音频绑定/);
});

test("假名专栏引用正式语料，促音沿用五组复核过的词对", () => {
  const catalog = loadContent();
  assert.deepEqual(catalog.kanaParticleNotes.map(({ kanaId, grammarId, exampleId, particleReading }) =>
    [kanaId, grammarId, exampleId, particleReading]), [
    ["k.は", "g.は.主題", "s.n5.w.001", "wa"],
    ["k.へ", "g.へ.方向", "s.n5.w.005", "e"],
  ]);
  const [lesson] = catalog.kanaConcepts;
  assert.equal(catalog.kanaConcepts.length, 1);
  assert.equal(lesson.concept.id, "c.促音");
  assert.deepEqual(lesson.concept.trigger, { mode: "at_first" });
  assert.deepEqual(lesson.body.title, ["促音 ", { ja: "っ／ッ" }]);
  assert.deepEqual(lesson.body.paragraphs.flat().filter((part) => typeof part === "object" && "key" in part), [
    { key: "sakka" }, { key: "k" }, { key: "xtu" }, { key: "ltu" },
  ]);
  assert.equal(lesson.body.retryHint, "再听一次，有小「っ」的一侧多一拍。");
  const pairs = new Map(catalog.kanaDiscrimination.map((pair) => [pair.id, pair]));
  assert.deepEqual(lesson.check.pairs.map((id) => pairs.get(id)?.options.map(({ meaning }) => meaning)), [
    ["坡道", "作家"], ["声音", "丈夫"], ["前面", "刚才"], ["穿上（着る的て形）", "邮票"], ["鱿鱼", "一家人"],
  ]);
});

test("假名专栏拒绝不匹配的普通读法和助词例句", () => {
  const catalog = loadContent();
  const [first, second] = catalog.kanaParticleNotes;
  assert.throws(() => checkContentReferences({ ...catalog, kanaParticleNotes: [first, first] }), /重复的假名读音专栏/);
  assert.throws(() => checkContentReferences({
    ...catalog, kanaParticleNotes: [{ ...first, exampleId: second.exampleId }, second],
  }), /没有使用.*g\.は\.主題/);
  assert.throws(() => checkContentReferences({
    ...catalog, kanaParticleNotes: [{ ...first, word: second.word }, second],
  }), /普通读法/);
});

test("假名概念拒绝悬空的讲解、适用项和词对，以及缺少词义的选项", () => {
  const catalog = loadContent();
  const [lesson] = catalog.kanaConcepts;
  assert.throws(() => checkContentReferences({
    ...catalog, kanaConcepts: [{ ...lesson, concept: { ...lesson.concept, body_id: "exp.missing" } }],
  }), /找不到假名概念讲解 exp\.missing/);
  assert.throws(() => checkContentReferences({
    ...catalog, kanaConcepts: [{ ...lesson, concept: { ...lesson.concept, applies_to: ["k.missing"] } }],
  }), /找不到平假名 k\.missing/);
  assert.throws(() => checkContentReferences({
    ...catalog, kanaConcepts: [{ ...lesson, concept: {
      ...lesson.concept, trigger: { mode: "after_examples", min_mastered: lesson.concept.applies_to.length + 1 },
    } }],
  }), /触发门槛不可达到/);
  assert.throws(() => checkContentReferences({
    ...catalog, kanaConcepts: [{ ...lesson, check: { ...lesson.check, pairs: ["kd.missing"] } }],
  }), /找不到辨音题组 kd\.missing/);

  const [id] = lesson.check.pairs;
  assert.throws(() => checkContentReferences({
    ...catalog, kanaDiscrimination: catalog.kanaDiscrimination.map((pair) => pair.id === id ? {
      ...pair, options: [{ ...pair.options[0], meaning: undefined }, pair.options[1]],
    } : pair),
  }), /需要词义和音频/);
});

test("N5 参考词形采用教学写法，同形词保留经复核的读法", () => {
  const catalog = loadContent();
  const vocabulary = new Map(catalog.vocabularySkeleton.map(({ form, readings }) => [form, readings]));
  for (const [older, preferred] of [
    ["煩い", "うるさい"], ["終る", "終わる"], ["御飯", "ご飯"], ["温い", "ぬるい"],
    ["晩御飯", "晩ご飯"], ["昼御飯", "昼ご飯"], ["曲る", "曲がる"],
  ]) {
    assert.ok(vocabulary.has(preferred), preferred);
    assert.ok(!vocabulary.has(older), older);
  }
  for (const [form, readings] of [
    ["何", ["なに", "なん"]], ["一月", ["ひとつき", "いちがつ"]],
    ["毎月", ["まいつき", "まいげつ"]], ["毎年", ["まいとし", "まいねん"]],
    ["昨夜", ["さくや", "ゆうべ"]], ["私", ["わたし", "わたくし"]],
  ] as const) {
    assert.deepEqual(vocabulary.get(form), [...readings], form);
  }
});

test("N5 的共享汉字词干保留同形线索并按义项标注差别", () => {
  const words = loadContent().knowledgePoints.filter((item) => item.type === "word");
  const byId = new Map(words.map((word) => [word.id, word]));
  for (const id of [
    "w.お茶.1", "w.ご飯.1", "w.行く.1", "w.来る.1", "w.帰る.1", "w.食べる.1",
    "w.飲む.1", "w.見る.1", "w.聞く.1", "w.読む.1", "w.書く.1", "w.買う.1", "w.会う.1",
  ]) {
    assert.equal(byId.get(id)?.zh_relation, "同形近义", id);
    assert.ok(byId.get(id)?.zh_trap, id);
  }
  assert.equal(byId.get("w.聞く.2")?.zh_relation, "同形异义");
  assert.match(byId.get("w.聞く.2")?.zh_trap ?? "", /先生に聞く/);
  assert.equal(byId.get("w.学生.1")?.zh_relation, "同形同义");
});
