import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const stage = "../docs/content-staging/n5/full/";
const output = new URL("../content/n5-starter-continuation.json", import.meta.url);
const vocabulary = read(stage + "vocabulary.json").items;
const grammar = read(stage + "grammar.json");
const existingWords = read("../content/n5-words.json");
const existingGrammar = read("../content/n5-grammar.json");
const existingIds = new Set([...existingWords, ...existingGrammar].map(({ id }) => id));
const existingAudio = new Set(read("../content/audio/n5/vocabulary.json").map(({ form, reading }) => JSON.stringify([form, reading])));
const existingMaterials = new Map([
  ...read("../content/starter-materials.json"), ...read("../content/n5-word-materials.json"),
].map(({ id, items }) => [id, items]));

// Bind each line to the vocabulary it uses and the taught grammar it illustrates.
// The final line in each block is the substitution exercise.
const course = {
  "04": [
    ["はじめまして 私 学生", "wa desu"],
    ["私 先生 名前 何", "wa desu ka-question"],
    ["名前 どうぞよろしく", "wa desu"],
    ["先生", "desu ka-question"],
  ],
  "05": [
    ["今 どこ いる", "ni-location ga-aru-ga-iru koko-soko-asoko-doko ka-question"],
    ["今 外 いる", "wa ni-location ga-aru-ga-iru"],
    ["私 家 帰る", "wa ni-destination masu"],
    ["今 家 いる", "wa ni-location ga-aru-ga-iru"],
  ],
  "06": [
    ["友達 今日 来る", "wa masu ka-question"],
    ["いいえ 明日 来る", "masu"],
    ["では 明日 会う", "masu"],
    ["今日 来る", "masu"],
  ],
  "07": [
    ["昨日 学校 行く", "ni-destination mashita ka-question"],
    ["はい 学校 勉強", "de-place mashita"],
    ["私 毎日 学校 行く", "wa ni-destination masu"],
    ["昨日 学校 行く", "ni-destination mashita"],
  ],
  "08": [
    ["ここ 電車 乗る", "de-place masu ka-question koko-soko-asoko-doko"],
    ["はい 次 駅 降りる", "no de-place masu"],
    ["ここ 降りる", "de-place masu koko-soko-asoko-doko"],
  ],
  "09": [
    ["この 道 まっすぐ 行く", "kono-sono-ano-dono masu ka-question"],
    ["はい そこ 右 曲がる", "koko-soko-asoko-doko masu"],
    ["左", "de-wa-arimasen-ja-nai ne"],
    ["そこ 左 曲がる", "koko-soko-asoko-doko masu"],
  ],
  "10": [
    ["店 ここ 近い", "wa kara-from ka-question"],
    ["いいえ 遠い 歩く", "masu ka-question"],
    ["時間 かかる 電車 行く", "ga-subject de-means masu"],
    ["店 ここ 遠い", "wa kara-from ka-question"],
  ],
  "11": [
    ["卵 買う", "o tai"],
    ["卵 いくつ", "wa ka-question"],
    ["二つ ください", "o-kudasai"],
    ["卵 二つ ください", "o o-kudasai"],
  ],
  "12": [
    ["鉛筆 一つ いくら", "wa ka-question"],
    ["百 円", "desu"],
    ["紙 ください", "mo o-kudasai"],
    ["紙 いくら", "wa ka-question"],
  ],
  "13": [
    ["朝ごはん 卵 食べる", "ni-time o masu ka-question"],
    ["はい 昼ご飯 卵 食べる", "ni-time mo o masu"],
    ["晩ご飯 何 作る", "wa o masu ka-question"],
    ["昼ご飯 卵 食べる", "ni-time o masu ka-question"],
  ],
  "14": [
    ["魚 肉 どちら 好き", "to-to-dochira-ga ga-suki-ga-kirai ka-question"],
    ["魚 好き 肉 嫌い", "wa ga-suki-ga-kirai"],
    ["魚 野菜 料理 作る", "to-and de-means o masu"],
    ["野菜 好き", "ga-suki-ga-kirai"],
  ],
  "15": [
    ["机 上 かばん 置く", "no o masu ka-question"],
    ["いいえ 机 下 置く", "no masu"],
    ["本 かばん 中", "wa no desu"],
    ["机 上 本 置く", "no o masu"],
  ],
  "16": [
    ["この 雑誌 読む", "kono-sono-ano-dono o masu ka-question"],
    ["新聞 読む 後 雑誌", "o ta ato-de masu"],
    ["では 先 写真 見る", "o masu"],
    ["先 新聞 読む", "o masu"],
  ],
  "17": [
    ["今 先生 話す", "ga-subject te-iru"],
    ["聞く 分かる 言葉 ある", "te-iru ga-but nai ga-aru-ga-iru"],
    ["後 言葉 意味 教える", "no o masu"],
    ["先生 今 言葉 意味 教える", "wa no o te-iru"],
  ],
  "18": [
    ["今日 天気 どう 雨 降る", "no wa ga-subject masu ka-question"],
    ["いいえ 雪 降る", "ga-subject masu"],
    ["では 傘 持つ 行く", "o te masu"],
    ["雪 降る", "ga-subject masu ka-question"],
  ],
  "19": [
    ["夏 暑い 冬 寒い", "wa ka-question"],
    ["はい 春 暖かい", "wa"],
    ["秋 涼しい", "wa"],
    ["冬 寒い", "wa"],
  ],
  "20": [
    ["お父さん お母さん 家 いる", "to-and wa ni-location ga-aru-ga-iru ka-question"],
    ["はい 父 母 姉 家 いる", "to-and wa ni-location ga-aru-ga-iru"],
    ["家族 みんな 家 いる", "wa ni-location ga-aru-ga-iru ka-question"],
    ["姉 家 いる", "mo ni-location ga-aru-ga-iru"],
  ],
  "21": [
    ["公園 犬 散歩", "de-place to-with masu ka-question"],
    ["はい 猫 家 いる", "wa ni-location ga-aru-ga-iru"],
    ["では 一緒 公園 遊ぶ", "de-place mashou"],
    ["公園 散歩", "de-place mashou"],
  ],
  "22": [
    ["誕生日 いつ", "wa desu ka-question"],
    ["今月 四日", "no desu"],
    ["私 誕生日 来月 二十日", "no wa desu"],
    ["来月 四日", "no desu"],
  ],
  "23": [
    ["午前 何時 起きる", "ni-time masu ka-question"],
    ["午前 七時 半 起きる 昨日 四時", "ni-time masu wa mashita"],
    ["午後 九時 寝る", "ni-time masu"],
    ["午前 七時 起きる", "ni-time masu"],
  ],
  "24": [
    ["学生 何人 来る", "wa masu ka-question"],
    ["二人 明日 一人", "desu wa"],
    ["今日 明日 三人", "to-and desu ne"],
    ["明日 一人 来る", "wa masu"],
  ],
  "25": [
    ["会社 自転車 行く", "e wa de-means masu ka-question"],
    ["今日 車 使う", "wa o masu"],
    ["会社 車 速い 便利", "made wa no-hou-ga-yori kute-de ne"],
    ["自転車 会社 行く", "de-means ni-destination masu"],
  ],
  "26": [
    ["電話 番号 分かる", "ga-subject masu ka-question"],
    ["分かる 先生 聞く", "masen ni-indirect-object masu"],
    ["お願いします 番号 紙 書く", "o te te-kudasai"],
    ["先生 聞く", "ni-indirect-object te te-kudasai"],
  ],
  "27": [
    ["部屋 暗い 電気 つける", "ga-subject desu o mashou-ka"],
    ["窓 開ける 明るい", "o mashou ku-naru-ni-naru masu"],
    ["では 後 窓 閉める", "ato-de o te-kudasai"],
    ["窓 開ける", "o te-kudasai"],
  ],
  "28": [
    ["どの 服 着る", "kono-sono-ano-dono o masu ka-question"],
    ["この 白い 服 着る", "kono-sono-ano-dono o masu"],
    ["では 黒い 上着 脱ぐ", "wa te-kudasai"],
    ["この 白い 服 着る", "kono-sono-ano-dono o te-kudasai"],
  ],
  "29": [
    ["朝 何 する", "o masu ka-question"],
    ["手 洗う 歯 磨く", "o te masu"],
    ["夜 お風呂 入る", "wa ni-destination masu"],
    ["朝 歯 磨く", "o masu"],
  ],
  "30": [
    ["頭 痛い", "ga-subject desu"],
    ["病院 行く", "e mashou"],
    ["医者 薬 もらう", "ni-indirect-object o mashou"],
    ["薬 飲む", "o te-kudasai"],
  ],
  "31": [
    ["先週 山 行く", "wa e mashita"],
    ["今週 学校 来週 海 旅行 行く", "wa desu e ni-iku masu"],
    ["海 旅行 楽しい", "e no wa desu ne"],
    ["来週 山 行く", "wa e masu"],
  ],
  "32": [
    ["次 休み 短い 一日 休む", "no wa desu dake masu"],
    ["私 一月 休む 長い 休み", "wa masu desu"],
    ["毎月 休み ある", "wa ga-aru-ga-iru masu ka-question"],
    ["一月 休む", "dake masu"],
  ],
  "33": [
    ["新しい かばん 大きい", "wa desu"],
    ["でも 荷物 重い", "ga-subject desu"],
    ["古い かばん 小さい 軽い", "wa kute-de desu"],
    ["新しい かばん 大きい 軽い", "wa kute-de desu"],
  ],
  "34": [
    ["今日 図書館 行く", "ni-destination masu ka-question"],
    ["いいえ 四月 一日 行く", "ni-time masu"],
    ["何時 会う", "ni-time masu ka-question"],
    ["四月 一日 四時 半 会う", "no ni-time masu"],
  ],
};

// Composition entries from the reviewed course dialogues. The complete expressions
// are heard in the dialogue and do not have separate reviewed recordings.
const composed = {
  七時: ["しちじ", "七点", "钟点用「時（じ）」。七点说「七時（しちじ）」。"],
  九時: ["くじ", "九点", "钟点用「時（じ）」。九点说「九時（くじ）」。"],
  四時: ["よじ", "四点", "四点说「四時（よじ）」。留意数字「四」在这里读「よ」。"],
  三人: ["さんにん", "三个人", "三个人说「三人（さんにん）」。一人、二人分别读「ひとり」「ふたり」。"],
  四月: ["しがつ", "四月", "月份用「月（がつ）」。四月说「四月（しがつ）」。"],
};

// Insert one blank in an existing reviewed line. The completed prompt must match that line.
const connectionReviews = {
  "starter.04": [
    ["desu", "s.n5.m2.04.a", "私は学生（　）。", "です", "用礼貌的句尾介绍自己是学生。"],
  ],
  "starter.05": [
    ["ni-location", "s.n5.m2.05.b", "今は外（　）います。", "に", "填标出人所在地点的助词。"],
  ],
  "starter.07": [
    ["ni-destination", "s.n5.m2.07.c", "私は毎日、学校（　）行きます。", "に", "把学校作为目的地，填与表示存在地点时写法相同的助词。"],
    ["de-place", "s.n5.m2.07.b", "学校（　）勉強しました。", "で", "填标出学习活动发生地点的助词。"],
    ["mashita", "s.n5.m2.07.a", "昨日、学校に行き（　）か。", "ました", "礼貌地询问昨天是否去了学校，填肯定的过去式句尾。"],
  ],
  "starter.10": [
    ["kara-from", "s.n5.m2.10.a", "店はここ（　）近いですか。", "から", "填标出从哪里算起的助词。"],
  ],
  "starter.12": [
    ["mo", "s.n5.m2.12.c", "紙（　）ください。", "も", "前面已买了铅笔。再加买纸，填表示「也」的助词。"],
  ],
  "starter.18": [
    ["ga-subject", "s.n5.m2.18.b", "雪（　）降ります。", "が", "在说明会下雪时，填标出降下什么的主语助词。"],
  ],
  "starter.25": [
    ["e", "s.n5.m2.25.a", "会社（　）は自転車で行きますか。", "へ", "填本句中读作 e 的方向助词，用该助词的假名写法。"],
    ["de-means", "s.n5.m2.25.a", "会社へは自転車（　）行きますか。", "で", "填标出所用交通方式的助词。"],
    ["made", "s.n5.m2.25.c", "会社（　）は車の方が速くて便利ですね。", "まで", "这里比较到公司这段路。填标出终点的助词。"],
  ],
};

const studies = { knowledgePoints: [], explanations: [], materials: [], starterLessons: [], vocabularyAudio: [], grammarReferences: [] };
const usedWords = new Map();
const usedGrammar = new Map();
const introduced = new Set(read("../content/starter-lessons.json").flatMap(({ dialogue }) => dialogue)
  .flatMap((id) => existingMaterials.get(id) ?? []));
const code = (value) => value.split(" ").filter(Boolean);
const grammarByReference = new Map(grammar.flatMap((entry) => entry.referenceIds.map((ref) => [ref, entry])));

function wordFor(form, target) {
  const matches = vocabulary.filter((word) => word.form === form && (!target || (
    (!target.wordId || word.id === target.wordId) &&
    (word.reading === target.reading || word.variants?.some(({ reading }) => reading === target.reading))
  )));
  if (matches.length === 1) return matches[0];
  if (!matches.length && (!target || target.supplement) && composed[form]) {
    const [reading, meaning, usage] = composed[form];
    if (target && reading !== target.reading) throw new Error(`组合词读音与大纲不符 ${form}`);
    return { id: `w.${form}.1`, form, reading, meaning, usage, pos: "数量词", composed: true };
  }
  throw new Error(`课程词汇需要明确区分 ${form} ${target?.reading ?? ""}`);
}

function grammarFor(ref) {
  const entry = grammarByReference.get(ref);
  if (!entry) throw new Error(`缺少语法参考 ${ref}`);
  return entry;
}

const milestones = read(stage + "curriculum.json").filter(({ id }) => Object.hasOwn(course, id.split(".")[1]));
const reviewedWritingVariants = new Map([["starter.32", { text: "ひと月だけ休みます。", reading: "ひとつきだけやすみます。" }]]);
for (const lesson of milestones) {
  const lines = [...lesson.dialogue, lesson.practice];
  const mapping = course[lesson.id.split(".")[1]];
  if (mapping.length !== lines.length) throw new Error(`课程行数改变 ${lesson.id}`);
  const targets = new Map(lesson.targets.map((target) => [target.form, { target, word: wordFor(target.form, target) }]));
  function attachLine(line, [words, patterns]) {
    const items = [...code(words).map((form) => {
      const word = targets.get(form)?.word ?? wordFor(form);
      usedWords.set(word.id, word);
      return word.id;
    }), ...code(patterns).map((ref) => {
      const entry = grammarFor(ref);
      usedGrammar.set(entry.id, entry);
      return entry.id;
    })];
    return {
      id: line.id, audioMaterialId: line.ref ?? line.id, kind: "sentence", text: line.text,
      reading: line.reading, zh: line.zh, items: [...new Set(items)], domain: "起步课",
      source: "curated", review: { status: "approved", reviewers: ["N5 全量文稿复核"] },
    };
  }

  const materials = lines.map((line, index) => attachLine(line, mapping[index]));
  const dialogueItems = new Set(materials.slice(0, -1).flatMap(({ items }) => items));
  const wordTargets = [...targets.values()].filter(({ target }) => !target.contrastOnly).map(({ word }) => word.id);
  const grammarTargets = lesson.grammar.map((ref) => grammarFor(ref).id).filter((id) => dialogueItems.has(id));
  const grammarReview = (connectionReviews[lesson.id] ?? []).map(([ref, source, prompt, answer, hint]) => {
    const item = grammarFor(ref).id;
    const example = materials.slice(0, -1).find(({ id }) => id === source);
    if (!grammarTargets.includes(item) || !example?.items.includes(item) ||
        !example.text.includes(prompt.replace("（　）", answer))) {
      throw new Error(`${lesson.id} 的语法复习题须能填回本课对话 ${source} ${item}`);
    }
    return { item, dimension: "接续", prompt, answer, hint };
  });
  for (const target of wordTargets) {
    if (!dialogueItems.has(target)) throw new Error(`${lesson.id} 的词汇未在对话中出现 ${target}`);
  }
  for (const item of dialogueItems) introduced.add(item);
  for (const item of materials.at(-1).items) {
    if (!introduced.has(item)) throw new Error(`${lesson.id} 的替换练习首次出现 ${item}`);
  }
  studies.materials.push(...materials);
  const { prompt, accepted, text, reading } = lesson.practice;
  const reviewedVariant = reviewedWritingVariants.get(lesson.id);
  const pairEnd = accepted.length - (reviewedVariant ? 1 : 0);
  if (pairEnd % 2 !== 0 || accepted[0] !== text || accepted[1] !== reading ||
      (reviewedVariant && accepted.at(-1) !== reviewedVariant.text)) {
    throw new Error(`${lesson.id} 的替换题答案应依次列出本课原句、假名及每组替代答案`);
  }
  const alternatives = [];
  for (let index = 2; index < pairEnd; index += 2) {
    alternatives.push({ text: accepted[index], reading: accepted[index + 1] });
  }
  if (reviewedVariant) alternatives.push(reviewedVariant);
  studies.starterLessons.push({
    id: lesson.id, title: lesson.title, dialogue: lesson.dialogue.map(({ id }) => id),
    targets: [...new Set([...wordTargets, ...grammarTargets])],
    dictation: lesson.dictation, substitution: lesson.practice.id,
    substitutionPractice: { prompt, accepted: alternatives },
    ...(grammarReview.length && { grammarReview }),
    ...(lesson.track === "starter-extension" && { optional: true }),
    ...(lesson.track === "starter-extension" && lesson.notes?.length && { notes: lesson.notes }),
  });
}

const idsToExamples = new Map();
for (const { id, items } of studies.materials) {
  for (const item of items) {
    if (!idsToExamples.has(item)) idsToExamples.set(item, []);
    idsToExamples.get(item).push(id);
  }
}

for (const word of usedWords.values()) {
  if (existingIds.has(word.id)) continue;
  const explanation = `exp.${word.id}`;
  const alternates = [...new Set((word.variants ?? []).map(({ reading }) => reading))].filter((x) => x !== word.reading);
  studies.knowledgePoints.push({
    id: word.id, type: "word", form: word.form, reading: word.reading,
    ...(alternates.length ? { alternate_readings: alternates } : {}),
    sense: word.meaning, levels: ["N5"], usage: [word.pos], corpus_freq: {},
    relations: { prereq: [], confusable: [] }, zh_relation: "无对应", explanation_id: explanation,
  });
  studies.explanations.push({
    id: explanation, body: word.usage || word.meaning, examples: idsToExamples.get(word.id).slice(0, 3), contrasts: [],
  });
  if (!word.composed && !existingAudio.has(JSON.stringify([word.form, word.reading]))) {
    if (word.audio) throw new Error(`既有词汇录音无法按词形和读音绑定 ${word.id}`);
    const hash = createHash("sha256").update(JSON.stringify(word.id)).digest("hex").slice(0, 16);
    studies.vocabularyAudio.push({ form: word.form, reading: word.reading, items: [word.id], audioMaterialId: `w.n5.full.${hash}` });
  }
}

for (const entry of usedGrammar.values()) {
  if (existingIds.has(entry.id)) continue;
  studies.grammarReferences.push({ itemId: entry.id, referenceIds: entry.referenceIds });
  const explanation = `exp.${entry.id}`;
  if (!entry.usage) throw new Error(`缺少语法讲解 ${entry.id}`);
  studies.knowledgePoints.push({
    id: entry.id, type: "grammar", pattern: entry.pattern, meaning: entry.usage,
    levels: ["N5"], usage: ["通用"], corpus_freq: {}, relations: { prereq: [], confusable: [] }, explanation_id: explanation,
  });
  studies.explanations.push({
    id: explanation, body: [entry.usage, ...(entry.contrasts ?? [])].join(" "),
    examples: idsToExamples.get(entry.id).slice(0, 3), contrasts: [],
  });
}

const json = JSON.stringify(studies, null, 2) + "\n";
if (process.argv.includes("--check")) {
  if (readFileSync(output, "utf8").replaceAll("\r\n", "\n") !== json) throw new Error("课程目录与已复核来源不一致");
} else {
  writeFileSync(output, json);
}
