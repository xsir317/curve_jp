import assert from "node:assert/strict";
import { test } from "node:test";
import type { ContentCatalog } from "../src/content/load.ts";
import { buildN5StudyCurriculum, buildN5StudySupplement, loadN5StudyCurriculum } from "../src/content/n5-study-curriculum.ts";
import type { KnowledgePoint } from "../src/domain/content.ts";

const fields = { levels: ["N5"] as const, usage: [], corpus_freq: {}, relations: { prereq: [], confusable: [] } };
function word(id: string, form: string, reading: string, sense: string): Extract<KnowledgePoint, { type: "word" }> {
  return { ...fields, levels: [...fields.levels], id, type: "word", form, reading, sense, explanation_id: `exp.${id}`, zh_relation: "无对应" };
}

function catalog(knowledgePoints: KnowledgePoint[]): ContentCatalog {
  return {
    knowledgePoints, materials: [], starterLessons: [], starterConcepts: [], starterTextReadings: [],
    explanations: knowledgePoints.flatMap(({ explanation_id }) => explanation_id ? [{ id: explanation_id, body: "已审讲解", examples: [], contrasts: [] }] : []),
    vocabularyAudio: [], vocabularySkeleton: [], grammarSkeleton: [], kanaDiscrimination: [], kanaParticleNotes: [], kanaConcepts: [],
  };
}

test("每个词义都可作答，词义题隐藏汉字，错配或同音异义的录音不出题", () => {
  const apple = word("apple", "林檎", "りんご", "苹果");
  const privateWord = { ...word("i", "私", "わたし", "我"), alternate_readings: ["わたくし"] };
  const candy = word("candy", "飴", "あめ", "糖果");
  const rain = word("rain", "雨", "あめ", "雨");
  const cake = word("cake", "ケーキ", "けーき", "蛋糕");
  const content = catalog([apple, privateWord, candy, rain, cake]);
  content.vocabularyAudio.push({ form: apple.form, reading: "wrong", audio: `audio/n5review/${"a".repeat(64)}.mp3`, items: [apple.id] },
    { form: privateWord.form, reading: privateWord.reading, audio: `audio/n5review/${"b".repeat(64)}.mp3`, items: [privateWord.id] },
    { form: rain.form, reading: rain.reading, audio: `audio/n5review/${"c".repeat(64)}.mp3`, items: [rain.id] });
  const units = new Map(buildN5StudyCurriculum(content).map((unit) => [unit.id, unit]));
  assert.equal(units.size, 5);
  assert.equal(units.get(apple.id)?.questions.find(({ dimension }) => dimension === "知义")?.prompt.includes("林檎"), false);
  assert.equal(units.get(apple.id)?.questions.some(({ dimension }) => dimension === "听辨"), false);
  assert.equal(units.get(apple.id)?.audio, undefined);
  assert.equal(units.get(rain.id)?.questions.some(({ dimension }) => dimension === "听辨" || dimension === "知义"), false);
  assert.match(units.get(rain.id)?.audio ?? "", /audio\/n5review/u);
  const typed = units.get(privateWord.id)?.questions.find(({ dimension }) => dimension === "读音");
  assert.deepEqual(typed?.accepted, ["わたし", "わたくし"]);
  assert.equal(typed?.hint, undefined);
  assert.equal(units.get(privateWord.id)?.questions.some(({ dimension }) => dimension === "听辨"), true);
  assert.equal(units.get(cake.id)?.requiresKatakana, true);
  assert.ok([...units.values()].every(({ questions }) => questions.some(({ dimension }) => dimension === "产出")));
});

test("保留已审语法题和前置，汉字选能区分多读的例词", () => {
  const wordPoint = word("drink", "飲む", "のむ", "喝");
  const first = { ...fields, levels: [...fields.levels], id: "grammar.a", type: "grammar" as const, pattern: "〜から", meaning: "原因",
    explanation_id: "exp.grammar.a", relations: { prereq: [wordPoint.id], confusable: [] } };
  const second = { ...first, id: "grammar.b", pattern: "〜まで", meaning: "终点", explanation_id: "exp.grammar.b" };
  const month = { ...fields, levels: [...fields.levels], id: "month", type: "kanji_reading" as const, form: "月", reading: "がつ" };
  const duration = { ...month, id: "duration", reading: "つき" };
  const content = catalog([wordPoint, first, second, month, duration]);
  const units = new Map(buildN5StudyCurriculum(content, {
    grammar: new Map([[first.id, { kind: "fill", prompt: "ここを補いなさい。", answers: ["飲んだ", "のんだ"] }]]),
    kanji: new Map([[month.id, { examples: [{ form: "一月", reading: "いちがつ" }, { form: "四月", reading: "しがつ" }] }],
      [duration.id, { examples: [{ form: "一月", reading: "ひとつき" }, { form: "毎月", reading: "まいつき" }] }]]),
  }).map((unit) => [unit.id, unit]));
  assert.deepEqual(units.get(first.id)?.prerequisites, [wordPoint.id]);
  const question = units.get(first.id)?.questions.find(({ dimension }) => dimension === "接续");
  assert.equal(question?.prompt, "ここを補いなさい。");
  assert.deepEqual(question?.accepted, ["飲んだ", "のんだ"]);
  assert.ok(units.get(second.id)?.questions.some(({ dimension }) => dimension === "理解"));
  assert.match(units.get(month.id)?.questions[0].prompt ?? "", /四月/u);
  assert.match(units.get(duration.id)?.questions[0].prompt ?? "", /毎月/u);
});

test("有已审教学包时，逐项检查知识点、听读前置和补充内容可达", {
  skip: !process.env.CURVE_N5_CURRICULUM_CHECK_DIR && "需挂载 N5 正式目录并设置 CURVE_N5_CURRICULUM_CHECK_DIR",
}, async () => {
  const dir = process.env.CURVE_N5_CURRICULUM_CHECK_DIR!;
  const { readN5TeachingCatalog } = await import("../src/content/load.ts");
  const { readMountedFixedListening } = await import("../src/content/fixed-listening.ts");
  const content = readN5TeachingCatalog(dir)!;
  const { units, resources } = loadN5StudyCurriculum(content, dir);
  assert.deepEqual(Object.fromEntries(["word", "grammar", "kanji_reading"].map((type) => [type, units.filter((unit) => unit.type === type).length])),
    { word: 699, grammar: 89, kanji_reading: 539 });
  assert.ok(units.every(({ questions }) => questions.length && questions.every(({ options, accepted }) =>
    accepted.length && (!options || options.length > 1 && accepted.every((answer) => options.includes(answer))))));
  const ids = new Set(units.map(({ id }) => id));
  const byId = new Map(units.map((unit) => [unit.id, unit]));
  const question = (id: string, dimension: string) => byId.get(id)?.questions.find((question) => question.dimension === dimension);
  assert.deepEqual(question("w.温かい.1", "产出")?.accepted, ["温かい", "あたたかい"]);
  assert.match(question("w.暖かい.1", "产出")?.prompt ?? "", /春/u);
  assert.deepEqual(question("w.家.1", "读音")?.accepted, ["いえ"]);
  assert.match(question("w.家.1", "读音")?.prompt ?? "", /家に子供がいます/u);
  assert.deepEqual(question("w.何.1", "读音")?.accepted, ["なに", "なん"]);
  assert.equal(question("w.何.1", "读音")?.prompt, "写出「何」的假名读音。");
  assert.equal(question("g.は.主題", "接续")?.accepted[0], "は");
  const byForm = new Map<string, Set<string>>();
  const normalizeReading = (reading: string) => reading.normalize("NFKC")
    .replace(/[ァ-ヶ]/gu, (letter) => String.fromCharCode(letter.charCodeAt(0) - 96));
  for (const item of content.knowledgePoints) {
    if (item.type !== "word" || !ids.has(item.id)) continue;
    const readings = byForm.get(item.form) ?? new Set();
    for (const reading of [item.reading, ...item.alternate_readings ?? []]) readings.add(normalizeReading(reading));
    byForm.set(item.form, readings);
  }
  assert.ok(content.vocabularySkeleton.filter(({ levels }) => levels.includes("N5")).every(({ form, readings }) =>
    readings.every((reading) => byForm.get(form)?.has(normalizeReading(reading)))));
  assert.ok(content.grammarSkeleton.filter(({ levels }) => levels.includes("N5")).every(({ sample_ids }) =>
    sample_ids.some((id) => byId.get(id)?.type === "grammar")));
  const learningIds = new Set([...ids, ...content.knowledgePoints.filter(({ type }) => type === "kana").map(({ id }) => id)]);
  assert.equal(ids.size, units.length);
  assert.ok(units.every(({ prerequisites }) => prerequisites.every((id) => learningIds.has(id))));
  const passages = readMountedFixedListening(dir);
  assert.equal(passages.length, 12);
  assert.ok(passages.every(({ prerequisites, pendingMappings }) => !pendingMappings.length && prerequisites.every(({ itemId }) => ids.has(itemId))));
  assert.deepEqual(resources, buildN5StudySupplement(content));
  assert.deepEqual(Object.fromEntries(["concept", "quantity"].map((type) => [type, resources.filter((resource) => resource.type === type).length])),
    { concept: 18, quantity: 18 });
  assert.ok(resources.every(({ prerequisites, minimumPrerequisites }) =>
    prerequisites.filter((id) => learningIds.has(id)).length >= minimumPrerequisites));
});
