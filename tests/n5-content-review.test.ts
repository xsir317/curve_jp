import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { inventoryMissing, isKanaReading, reviewRow, renderReviewTable, readReviewDecisions, approvedAudio, missingWordAudio } from "../tools/build-n5-content-review.mjs";

test("N5 scope counts exact source spellings and all listed readings", () => {
  const catalog = [{ form: "一月", readings: ["ひとつき", "いちがつ"] }, { form: "パン", readings: ["パン"] }];
  assert.deepEqual(inventoryMissing(catalog, [{
    sources: [{ form: "一月", reading: "ひとつき" }, { form: "パン", reading: "ぱん" }],
  }]), { missing: ["一月／いちがつ", "パン／パン"], unknown: ["パン／ぱん"] });
  assert.equal(isKanaReading("しがつついたちにいきます。"), true);
  assert.equal(isKanaReading("ばすでいきましょう。"), true);
  assert.equal(isKanaReading("えきから十ぷん。"), false);
  assert.equal(isKanaReading("。"), false);
});

test("regenerating a review preserves remarks by ID and invalidates a changed content version", () => {
  const item = { id: "s.01", text: "一日", reading: "ついたち", zh: "一号" };
  const row = reviewRow(item.id, [item.text, item.reading, item.zh], item);
  const previous = renderReviewTable("日期", [row]).replace(" 待复核 |  |", " 通过 | 经核对 \\| 原意见 |");
  assert.deepEqual(readReviewDecisions(previous).get(item.id), { version: row.version, status: "通过", note: "经核对 \\| 原意见" });
  const changed = { ...item, reading: "いちにち", zh: "一天" };
  const changedRow = reviewRow(changed.id, [changed.text, changed.reading, changed.zh], changed);
  const decisions = readReviewDecisions(renderReviewTable("日期", [changedRow], previous));
  assert.equal(decisions.get(item.id)?.status, "待复核");
  assert.match(decisions.get(item.id)?.note ?? "", /旧版.*原意见/);
  assert.notEqual(changedRow.version, row.version);
});

test("audio planning waits for the reviewed version and deduplicates reused sentence IDs", () => {
  const example = { id: "s.01", text: "一日です。", reading: "ついたちです。", zh: "是一号。" };
  const first = reviewRow("w.01", ["一日"], { example });
  const second = reviewRow("g.01", ["です"], { example });
  first.audio = [example];
  second.audio = [example];
  const decisions = new Map([["w.01", { version: first.version, status: "通过", note: "" }]]);
  assert.throws(() => approvedAudio([first, second], decisions), /g.01/);
  decisions.set("g.01", { version: second.version, status: "通过", note: "" });
  assert.deepEqual(approvedAudio([first, second], decisions), [example]);
});

test("词汇配音清单包含缺少录音的同义读法，已有录音按读法复用", () => {
  const word = { id: "w.昨夜.1", form: "昨夜", meaning: "昨晚", reading: "ゆうべ", audio: "old.mp3", variants: [
    { reading: "さくや" }, { reading: "ゆうべ", audio: "old.mp3" },
  ] };
  assert.deepEqual(missingWordAudio(word).map(({ reading }) => reading), ["さくや。"]);
  assert.equal(missingWordAudio({ ...word, audio: undefined }).length, 1);
});

test("N5 增补句型都有讲解和例题，原有词条也都有具体词性", () => {
  const draft = (name: string) => JSON.parse(readFileSync(`docs/content-staging/n5/full/${name}.json`, "utf8"));
  const grammar = draft("grammar") as { referenceIds: string[]; example?: { reading: string }; exercise: { answers: string[] } }[];
  for (const id of ["shika-nai", "zutsu", "giving-ageru", "giving-kureru", "receiving-morau", "toki"]) {
    const entry = grammar.find(({ referenceIds }) => referenceIds.includes(id));
    assert.ok(entry?.example && isKanaReading(entry.example.reading), id);
    assert.ok(entry.exercise.answers.length > 0, id);
  }
  const words = draft("vocabulary").items as { pos: string; form: string }[];
  assert.ok(words.every(({ pos }) => pos?.trim() && pos !== "已收录词汇"));
  for (const form of ["あげる", "くれる", "もらう"]) assert.ok(words.some((word) => word.form === form), form);
});

test("分级暂存目录保存文稿并用于生成内容复核表", () => {
  assert.ok(existsSync("docs/content-staging/n4/draft/grammar.md"));
  assert.ok(existsSync("docs/content-staging/n5/full/documents/curriculum.md"));
  const result = spawnSync(process.execPath, ["tools/build-n5-content-review.mjs", "--check"], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  const { reviewRows } = JSON.parse(result.stdout) as { reviewRows: number };
  assert.ok(Number.isInteger(reviewRows) && reviewRows > 0);
});
