import assert from "node:assert/strict";
import { checkQuestionReview } from "../tools/check-question-review.ts";
import { test } from "node:test";
import type { ContentCatalog } from "../src/content/load.ts";
import { buildN5StudyCurriculum, buildN5StudySupplement, loadN5StudyCurriculum } from "../src/content/n5-study-curriculum.ts";
import type { KnowledgePoint } from "../src/domain/content.ts";

test("送审题号、选项、判分与 N5 产出提示对应", () => {
  assert.equal(checkQuestionReview(), 857);
});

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

test("同一个字作名词、量词或日期时，题面交代所考用法", () => {
  const points = [word("w.人.2", "人", "にん", "人、位（人数的量词）"),
    ...[["人", "ひと"], ["一日", "ついたち"], ["四", "し"]].map(([form, reading]) => ({
      ...fields, levels: [...fields.levels], type: "kanji_reading" as const, id: `kr.${form}.${reading}`, form, reading,
    }))];
  const tasks = new Map(buildN5StudyCurriculum(catalog(points)).map(unit =>
    [unit.id, unit.questions.find(q => q.dimension === "读音")!]));
  assert.match(tasks.get("w.人.2")!.prompt, /三人/u);
  assert.match(tasks.get("kr.人.ひと")!.prompt, /あの人/u);
  assert.match(tasks.get("kr.一日.ついたち")!.prompt, /每月/u);
  assert.match(tasks.get("kr.四.し")!.prompt, /四月/u);
  assert.deepEqual(tasks.get("kr.一日.ついたち")!.accepted, ["ついたち"]);
});

test("九人只练词卡的きゅう，词卡的其他读法仍可独立使用", () => {
  const nine = word("w.九.1", "九", "きゅう", "九");
  const content = catalog([nine]);
  const source = { vocabulary: new Map([[nine.id, ["九", "きゅう", "く"]]]) };
  const accepted = () => buildN5StudyCurriculum(content, source)[0].questions.find(q => q.dimension === "产出")!.accepted;
  assert.deepEqual(accepted(), ["九", "きゅう", "く"]);
  content.materials.push({ id: "s.nine", kind: "sentence", text: "子供が九人います。", reading: "こどもがきゅうにんいます。",
    zh: "有九个孩子。", items: [nine.id], domain: "人数", source: "curated", review: { status: "approved", reviewers: [] } });
  assert.deepEqual(accepted(), ["九", "きゅう"]);
});

test("月份和钟点填空限定语境读法，独立数词仍可使用其他写法", () => {
  const four = word("w.四.1", "四", "し", "四");
  const seven = word("w.七.1", "七", "しち", "七");
  const content = catalog([four, seven]);
  const source = { vocabulary: new Map([[four.id, ["四", "し", "よん"]], [seven.id, ["七", "しち", "なな"]]]) };
  const production = () => buildN5StudyCurriculum(content, source).map(unit =>
    unit.questions.find(q => q.dimension === "产出")!);
  assert.deepEqual(production().map(q => q.accepted), [["四", "し", "よん"], ["七", "しち", "なな"]]);
  for (const [id, text, reading] of [[four.id, "四月です。", "しがつです。"], [seven.id, "七時です。", "しちじです。"]]) {
    content.materials.push({ id: "s." + id, kind: "sentence", text, reading, zh: text, items: [id],
      domain: "时间", source: "curated", review: { status: "approved", reviewers: [] } });
  }
  const questions = production();
  assert.deepEqual(questions.map(q => q.accepted), [["四", "し"], ["七", "しち"]]);
  assert.match(questions[0].prompt, /「4」/u);
  assert.match(questions[1].prompt, /「7」/u);
});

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
  checkQuestionReview(units);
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
  assert.deepEqual(question("w.四.1", "产出")?.accepted, ["四", "し"]);
  assert.deepEqual(question("w.七.1", "产出")?.accepted, ["七", "しち"]);
  assert.deepEqual(question("w.九.1", "产出")?.accepted, ["九", "きゅう"]);
  assert.match(question("w.半.1", "产出")?.prompt ?? "", /一个汉字/u);
  assert.equal(question("w.店.1", "产出")?.prompt, "填写表示「卖东西的商铺」的词。（　　）で卵を買います。");
  for (const [id, expected] of Object.entries({
    "w.店.1": ["店", "みせ", "お店", "おみせ"], "w.ふろ.1": ["ふろ", "風呂"],
    "w.お弁当.1": ["お弁当", "おべんとう", "弁当", "べんとう"],
    "w.お皿.1": ["お皿", "おさら", "皿", "さら"], "w.お酒.1": ["お酒", "おさけ", "酒", "さけ"],
  })) assert.deepEqual(question(id, "产出")?.accepted, expected, id);
  assert.ok(units.every(u => !question(u.id, "产出")?.hint?.includes("读音以")));
  assert.equal(question("kr.開.あ", "读音")?.wholeReading, "あける");
  assert.equal(question("kr.夜.や", "读音")?.wholeReading, undefined);
  assert.match(question("kr.日.にち", "读音")?.prompt ?? "", /毎日/u);
  assert.match(question("kr.開.あ", "读音")?.prompt ?? "", /ドアを開ける/u);
  assert.match(question("kr.時.じ", "读音")?.prompt ?? "", /三時/u);
  assert.match(question("w.半.1", "产出")?.prompt ?? "", /六時（　　）/u);
  assert.doesNotMatch(question("w.半.1", "读音")?.prompt ?? "", /七時|四時/u);
  for (const unit of units.filter(({ type }) => type === "word")) {
    const task = question(unit.id, "产出")!;
    const label = task.prompt.match(/表示「(.+?)」/u)?.[1];
    assert.ok(label, unit.id);
    assert.ok(!task.accepted.some(answer => label.includes(answer)), unit.id);
  }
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

test("同辅音的三组词用语境区分，移除重复的首音提示", () => {
  const pairs = [["そこ","そこ","那里"], ["あそこ","あそこ","那里"], ["閉める","しめる","关闭，关上"],
    ["閉まる","しまる","关闭，关上"], ["ふろ","ふろ","洗澡；浴室"], ["お風呂","おふろ","洗澡；浴室"]];
  const tasks = buildN5StudyCurriculum(catalog(pairs.map(([form, reading, sense]) => word(`w.${form}.1`, form, reading, sense))))
    .map(unit => unit.questions.find(q => q.dimension === "产出")!);
  assert.ok(tasks.every(q => !q.hint));
  for (const [index, cue] of ["听话人身边", "离双方都远", "ドアを", "ドアが", "日常基本说法", "礼貌说法"].entries()) {
    assert.ok(tasks[index].prompt.includes(cue), tasks[index].prompt);
  }
  assert.deepEqual(tasks[4].accepted, ["ふろ", "風呂"]);
  assert.deepEqual(tasks[5].accepted, ["お風呂", "おふろ"]);
});

test("只兼容当前语境中已核对的完整读音，保留单字主答案", () => {
  const examples = [
    ["入", "はい", "入る", "はいる"], ["開", "あ", "開く", "あく"], ["夜", "や", "今夜", "こんや"],
    ["降", "ふ", "降る", "おりる"], ["弾", "ひ", "弾く", "ひく"],
  ];
  const points = examples.map(([form, reading]) => ({ ...fields, levels: [...fields.levels],
    type: "kanji_reading" as const, id: `kr.${form}.${reading}`, form, reading }));
  const kanji = new Map(points.map(({ id }, i) => [id, { examples: [{ form: examples[i][2], reading: examples[i][3] }] }]));
  const tasks = buildN5StudyCurriculum(catalog(points), { kanji }).map(unit => unit.questions[0]);
  assert.deepEqual(tasks[0].accepted, ["はい"]);
  assert.deepEqual(tasks.map(q => q.wholeReading), ["はいる", undefined, undefined, undefined, "ひく"]);
});

test("仅给审定的词汇产出题兼容お，读音题不放宽", () => {
  const rows = [
    ["店", "みせ", "店，商店", "お店", "おみせ"],
    ["お弁当", "おべんとう", "便当；盒饭", "弁当", "べんとう"],
    ["お皿", "おさら", "盘子", "皿", "さら"],
    ["お酒", "おさけ", "酒；含酒精的饮品", "酒", "さけ"],
    ["お茶", "おちゃ", "茶"], ["お菓子", "おかし", "点心，零食"], ["お金", "おかね", "钱"],
    ["お手洗い", "おてあらい", "洗手间"], ["お知らせ", "おしらせ", "通知、告示"],
  ];
  const units = buildN5StudyCurriculum(catalog(rows.map(([form, reading, sense]) => word(`w.${form}.1`, form, reading, sense))));
  for (const [i, unit] of units.entries()) {
    const [form, reading, , ...variants] = rows[i];
    const production = unit.questions.find(q => q.dimension === "产出")!;
    assert.deepEqual(production.accepted, [form, reading, ...variants]);
    assert.deepEqual(unit.questions.find(q => q.dimension === "读音")?.accepted, [reading]);
    if (form === "店") assert.doesNotMatch(production.prompt, /一个汉字/u);
    if (form === "お酒") assert.doesNotMatch(production.prompt, /酒/u);
  }
});
