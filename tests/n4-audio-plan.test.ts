import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildN4AudioPlan, readN4AudioReferences } from "../tools/build-n4-audio-plan.ts";

const draft = "docs/content-staging/n4/draft";
const realDraft = {
  vocabulary: readFileSync(`${draft}/vocabulary.md`, "utf8"),
  grammar: readFileSync(`${draft}/grammar.md`, "utf8"),
  materials: readFileSync(`${draft}/materials.md`, "utf8"),
};

test("covers reviewed N4 audio with one stable recording for exact duplicate sentences", async () => {
  const references = readN4AudioReferences(realDraft);
  const { entries, scope } = await buildN4AudioPlan(references);
  assert.deepEqual(scope, { references: 1406, recordings: 1402, reused: 0, synthesis: 1402 });
  const humanChecked = entries.filter(({ riskFlags }) => riskFlags.includes("reviewed-pronunciation-reference"));
  assert.equal(humanChecked.length, 38);
  assert.ok(humanChecked.every(({ expected, readingNeedsReview, sensitive }) => expected && !readingNeedsReview && sensitive));
  const topic = entries.find(({ original }) => original === "0434");
  assert.equal(topic?.id, "n4.sentence.a85b3dc5911ff447287f");
  assert.equal(topic?.reading, "かのじょはこころがやさしいです。");
  assert.equal(topic?.expected, "かのじょわこころがやさしいです。");
  assert.ok(topic?.riskFlags.includes("reviewed-pronunciation-reference"));
  const leaf = entries.find(({ original }) => original === "0950");
  assert.equal(leaf?.source, "木の葉が赤くなりました。");
  assert.equal(leaf?.expected, "このはがあかくなりました。");
  const either = entries.filter(({ original }) => ["1103", "1104"].includes(original));
  assert.deepEqual(either.map(({ reading, expected }) => [reading, expected]), [
    ["または", "またわ"], ["でんしゃまたはばすでいきます。", "でんしゃまたわばすでいきます。"],
  ]);
  assert.equal(entries.filter(({ references }) => references[0].kind === "word").length, 630);
  assert.equal(new Set(entries.map(({ id }) => id)).size, 1402);
  assert.equal(entries[0].number, 1);
  assert.equal(entries[0].original, "0001");
  assert.equal(entries[0].audio, "audio/0001.mp3");
  const reusedSentence = entries.find(({ source }) => source === "先生はもう帰られました。");
  assert.deepEqual(reusedSentence?.references.map(({ rowId, part }) => [rowId, part]), [
    ["sonkeigo", 1], ["N4-GC05", 1], ["N4-M04", 2],
  ]);
  assert.equal(reusedSentence?.references[2].role, "学生");
  assert.ok(reusedSentence?.references.every(({ sourceFile, sourceLine }) =>
    sourceFile.startsWith(draft) && sourceLine > 1));
  const reversed = await buildN4AudioPlan([...references].reverse());
  assert.deepEqual(new Map(reversed.entries.map(({ id, source }) => [id, source])),
    new Map(entries.map(({ id, source }) => [id, source])));
});

test("binds a reviewed reading to the sentence and exact kana regardless of its displayed number", async () => {
  const references = readN4AudioReferences(realDraft);
  const actual = references.find(({ rowId, kind }) => rowId === "V484" && kind === "vocabulary-example")!;
  const checkFlag = "reviewed-pronunciation-reference";
  const [changedWriting, changedReading, matching] = (await buildN4AudioPlan([
    { ...actual, id: "changed-writing", source: actual.source.replace("大勢", "沢山") },
    { ...actual, id: "changed-reading", reading: actual.reading.replace("おおぜい", "たくさん") },
    actual,
  ])).entries;
  assert.equal(matching.original, "0003");
  assert.equal(matching.expected, "おおぜいのひとのまえではなすのわはずかしいです。");
  assert.equal(matching.method, "approved-kana-fallback");
  assert.equal(matching.text, actual.reading);
  assert.ok(matching.riskFlags.includes(checkFlag));
  for (const entry of [changedWriting, changedReading]) {
    assert.notEqual(entry.id, matching.id);
    assert.ok(!entry.riskFlags.includes(checkFlag));
    assert.equal(entry.expected, null);
  }
});

test("keeps the original spelling and curated kana separate from the audible particles", async () => {
  const references = readN4AudioReferences(realDraft);
  const sentence = references.find(({ source }) => source === "朝ご飯を食べないで学校へ行きました。")!;
  const heads = references.filter(({ kind, source }) => kind === "word" && ["明日", "部屋"].includes(source));
  assert.ok(heads.some(({ source }) => source === "明日"));
  const plan = await buildN4AudioPlan([{
    ...sentence, source: "母は部屋へ本を運びました。", reading: "はははへやへほんをはこびました。",
  }, ...heads]);
  const first = plan.entries[0];
  assert.equal(first.source, "母は部屋へ本を運びました。");
  assert.equal(first.reading, "はははへやへほんをはこびました。");
  assert.equal(first.expected, "ははわへやえほんおはこびました。");
  assert.equal(first.readingNeedsReview, false);
  assert.ok(first.riskFlags.includes("lexical-ha-he"));
  const tomorrow = plan.entries.find(({ source }) => source === "明日");
  assert.equal(tomorrow?.text, "あす");
  assert.equal(tomorrow?.expected, "あす");
});

test("forces reviewed counter and time readings into synthesis while retaining sentence context when it aligns", async () => {
  const references = readN4AudioReferences(realDraft);
  const plan = await buildN4AudioPlan(references.filter(({ rowId }) => ["V013", "V068", "V416"].includes(rowId)));
  const tomorrow = plan.entries.find(({ source }) => source === "明日の朝、もう一度ご連絡します。");
  assert.match(tomorrow!.text, /^あすの/u);
  for (const target of [{ rowId: "V068", literal: "一つ", kana: "ひとつ" },
    { rowId: "V416", literal: "百点", kana: "ひゃくてん" }]) {
    const entry = plan.entries.find(({ references }) => references[0].rowId === target.rowId && references[0].kind === "vocabulary-example");
    assert.ok(entry?.text.includes(target.kana));
    assert.ok(!entry?.text.includes(target.literal));
    assert.ok(entry?.riskFlags.includes("numeric-or-time"));
  }
});

test("keeps Katakana word forms in synthesis while retaining curated Kana for reading checks", async () => {
  const references = readN4AudioReferences(realDraft);
  const sources = new Set([
    "テニス", "消しゴム", "チェックする", "バスは十分おきに来ます。",
    "料理の後でガスを止めます。", "このボタンを押すと、ドアが開きます。",
  ]);
  const { entries } = await buildN4AudioPlan(references.filter(({ source }) => sources.has(source)));
  assert.equal(entries.length, sources.size);
  for (const source of ["テニス", "消しゴム", "チェックする"]) {
    assert.equal(entries.find((entry) => entry.source === source)?.text, source);
  }
  assert.equal(entries.find(({ source }) => source === "テニス")?.expected, "てにす");
  const bus = entries.find(({ source }) => source === "バスは十分おきに来ます。")!;
  assert.equal(bus.method, "approved-kana-fallback");
  assert.equal(bus.text, "バスはじゅっぷんおきにきます。");
  assert.equal(bus.expected, "ばすわじゅっぷんおきにきます。");
  assert.equal(entries.find(({ source }) => source === "料理の後でガスを止めます。")?.text,
    "りょうりのあとでガスをとめます。");
  assert.equal(entries.find(({ source }) => source === "このボタンを押すと、ドアが開きます。")?.text,
    "このボタンをおすと、ドアがあきます。");
});

test("uses authored Kanji for confirmed headwords and preserves explicit readings when required", async () => {
  const references = readN4AudioReferences(realDraft);
  const matches = new Map([["意見", "いけん"], ["枝", "えだ"], ["火事", "かじ"], ["お祝い", "おいわい"]]);
  const explicit = new Map([["明日", "あす"], ["十分", "じゅうぶん"]]);
  const heads = references.filter(({ kind, source }) => kind === "word" && (matches.has(source) || explicit.has(source)));
  const actual = heads.find(({ source }) => source === "火事")!;
  const { entries } = await buildN4AudioPlan([...heads, { ...actual, id: "unconfirmed-word", reading: "ひごと" }]);
  for (const [source, reading] of matches) {
    const entry = entries.find((candidate) => candidate.source === source && candidate.reading === reading);
    assert.equal(entry?.text, source);
    assert.equal(entry?.method, "written");
    assert.equal(entry?.expected, reading);
  }
  for (const [source, reading] of explicit) {
    const entry = entries.find((candidate) => candidate.source === source && candidate.reading === reading);
    assert.equal(entry?.text, reading);
    assert.equal(entry?.method, "isolated-kana");
    assert.equal(entry?.expected, reading);
  }
  const mismatch = entries.find(({ reading }) => reading === "ひごと");
  assert.equal(mismatch?.text, "ひごと");
});

test("retains Katakana in counters and sends ambiguous readings back for review", async () => {
  const reference = readN4AudioReferences(realDraft).find(({ kind }) => kind === "vocabulary-example")!;
  const { entries: [counter, ambiguous, unmatched] } = await buildN4AudioPlan([
    { ...reference, source: "五キロ歩きました。", reading: "ごきろあるきました。" },
    { ...reference, id: "ambiguous-katakana", source: "明日、ガスが好きな人が集まります。",
      reading: "あす、がすがすきなひとがあつまります。" },
    { ...reference, id: "unmatched-katakana", source: "新品のテレビです。", reading: "しんぴんのびでおです。" },
  ]);
  assert.equal(counter.method, "mixed-approved-kana");
  assert.equal(counter.text, "ごキロ歩きました。");
  for (const entry of [ambiguous, unmatched]) {
    assert.equal(entry.method, "written");
    assert.equal(entry.text, entry.source);
    assert.equal(entry.expected, null);
    assert.equal(entry.readingNeedsReview, true);
    assert.ok(entry.riskFlags.includes("unverified-pronunciation"));
  }
});

test("does not merge homographs, different spellings or repeated ids; marks an unverified spoken reference", async () => {
  const original = readN4AudioReferences(realDraft).find(({ source }) => source === "朝ご飯を食べないで学校へ行きました。")!;
  const contrast = [
    { ...original, id: "1", source: "開く。", reading: "ひらく。" },
    { ...original, id: "2", source: "開く。", reading: "あく。" },
    { ...original, id: "3", source: "空く。", reading: "あく。" },
    { ...original, id: "4", source: "母は本を読む。", reading: "はははもじをよむ。" },
  ];
  const { entries } = await buildN4AudioPlan(contrast);
  assert.equal(entries.length, 4);
  assert.equal(entries[3].readingNeedsReview, true);
  assert.equal(entries[3].expected, null);
  await assert.rejects(buildN4AudioPlan([original, original]), /引用编号重复/u);
});

test("refuses unreviewed rows, incomplete scenario reviews and mismatched example pairs", () => {
  assert.throws(() => readN4AudioReferences({ ...realDraft,
    vocabulary: realDraft.vocabulary.replace("| 已修订 |", "| 待审 |"),
  }), /V000.*待审/u);
  assert.throws(() => readN4AudioReferences({ ...realDraft,
    grammar: realDraft.grammar.replace("。／だいじなかみをすててしまいました。", "。"),
  }), /te-shimau-chau.*段数/u);
  assert.throws(() => readN4AudioReferences({ ...realDraft,
    materials: realDraft.materials.replace("| N4-M01 | 正确 |", "| N4-M01 | 待审 |"),
  }), /N4-M01.*待审/u);
});
