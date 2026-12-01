import assert from "node:assert/strict";
import { test } from "node:test";
import { batches, validateDraft } from "../tools/draft-n5-vocabulary.mjs";

const entry = { key: "001", form: "一月", reading: "ひとつき" };
const valid = { key: "001", pos: "名词", meaning: "一个月", usage: "指一个月的时长。", text: "一月、休みます。", reading: "ひとつき、やすみます。", zh: "休息一个月。" };

test("batch splits are deterministic and each requested record is validated exactly once", () => {
  assert.deepEqual(batches(["a", "b", "c"], 2), [["a", "b"], ["c"]]);
  assert.deepEqual(validateDraft([entry], { rows: [valid] }), [valid]);
  assert.throws(() => validateDraft([entry], { rows: [] }), /001/);
  assert.throws(() => validateDraft([entry], { rows: [valid, valid] }), /001/);
});

test("draft examples cannot use a mixed or numeric string as their kana reading", () => {
  assert.throws(() => validateDraft([entry], { rows: [{ ...valid, reading: "1つき、やすむ。" }] }), /001/);
  assert.throws(() => validateDraft([entry], { rows: [{ ...valid, reading: "一月、やすむ。" }] }), /001/);
  assert.throws(() => validateDraft([entry], { rows: [{ ...valid, text: "休みます。" }] }), /001/);
});
