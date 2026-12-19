import assert from "node:assert/strict";
import { setTimeout } from "node:timers/promises";
import { test } from "node:test";
import { transliterateJapaneseInput } from "../src/domain/japanese-input.ts";
import { bindJapaneseInput, isImeEnter } from "../src/web/japanese-input.ts";

class TestInput extends EventTarget {
  value = "";
}

function setupInput(script?: "katakana") {
  const form = new EventTarget();
  const input = new TestInput();
  const preview = { textContent: "" };
  const guide = { textContent: "" };
  const submissions: Array<{ raw: string; kana: string }> = [];
  const dispose = bindJapaneseInput({
    form: form as HTMLFormElement,
    input: input as unknown as HTMLInputElement,
    preview, guide,
    script,
    onSubmit: (answer) => submissions.push(answer),
  });
  return { form, input, preview, guide, submissions, dispose };
}

function pressEnter(input: EventTarget, overrides: Partial<KeyboardEvent> = {}) {
  const event = Object.assign(new Event("keydown", { cancelable: true }), {
    key: "Enter",
    isComposing: false,
    keyCode: 13,
    repeat: false,
    ...overrides,
  });
  input.dispatchEvent(event);
  return event;
}

function submit(form: EventTarget) {
  return form.dispatchEvent(new Event("submit", { cancelable: true }));
}

test("罗马字转成平假名，保留日文输入法送来的假名、汉字和标点", () => {
  assert.equal(transliterateJapaneseInput("KANJI、カタカナと漢字。"), "かんじ、カタカナと漢字。");
  assert.equal(transliterateJapaneseInput("nihon"), "にほん");
  assert.equal(transliterateJapaneseInput("konnichiha"), "こんにちは");
});

test("罗马字末尾单 n 和双 n 在预览和提交中都表示一个拨音", () => {
  for (const [keys, kana] of [
    ["n", "ん"], ["nn", "ん"], ["nin", "にん"], ["ninn", "にん"], ["NINN", "にん"], [" ninn ", " にん "],
    ["にnn", "にん"], ["ninn、さん", "にん、さん"], ["ninnnn", "にんん"],
    ["ni", "に"], ["nina", "にな"], ["ninna", "にんな"], ["nihok", "にほk"],
    ["annai", "あんない"], ["konnichiha", "こんにちは"], ["nin'n", "にんん"],
  ]) {
    assert.equal(transliterateJapaneseInput(keys), kana, keys);
  }
});

test("小假名指导的罗马字示例同时适用于实时预览和提交转写", () => {
  for (const [keys, kana] of [
    ["xa", "ぁ"], ["la", "ぁ"], ["xi", "ぃ"], ["li", "ぃ"], ["xu", "ぅ"], ["lu", "ぅ"],
    ["xe", "ぇ"], ["le", "ぇ"], ["xo", "ぉ"], ["lo", "ぉ"],
    ["xya", "ゃ"], ["lya", "ゃ"], ["xyu", "ゅ"], ["lyu", "ゅ"], ["xyo", "ょ"], ["lyo", "ょ"],
    ["xtu", "っ"], ["ltu", "っ"], ["kya", "きゃ"], ["sakka", "さっか"], ["gakkou", "がっこう"],
  ]) {
    assert.equal(transliterateJapaneseInput(keys), kana, keys);
  }
});

test("只对回车启用组字按键判定，兼容 Safari 的 229", () => {
  const enter = { key: "Enter", isComposing: false, keyCode: 13 };
  assert.equal(isImeEnter(enter, true), true);
  assert.equal(isImeEnter({ ...enter, isComposing: true }, false), true);
  assert.equal(isImeEnter({ ...enter, keyCode: 229 }, false), true);
  assert.equal(isImeEnter(enter, false), false);
  assert.equal(isImeEnter({ key: "Process", isComposing: true, keyCode: 229 }, true), false);
});

test("回车和按钮共用原生表单提交，预览不修改原始输入", () => {
  const { form, input, preview, submissions, dispose } = setupInput();
  input.value = "nihon";
  input.dispatchEvent(new Event("input"));
  assert.equal(preview.textContent, "にほん");
  assert.equal(input.value, "nihon");
  assert.equal(pressEnter(form).defaultPrevented, false);
  assert.equal(submissions.length, 0);
  assert.equal(submit(form), false);
  assert.deepEqual(submissions, [{ raw: "nihon", kana: "にほん" }]);
  assert.equal(pressEnter(form, { repeat: true }).defaultPrevented, true);

  input.value = "漢字";
  input.dispatchEvent(new Event("input"));
  assert.equal(preview.textContent, "漢字");
  submit(form);
  assert.deepEqual(submissions.at(-1), { raw: "漢字", kana: "漢字" });
  input.value = "   ";
  submit(form);
  assert.equal(submissions.length, 2);
  dispose();
  input.value = "ai";
  assert.equal(submit(form), true);
  assert.equal(submissions.length, 2);
});

test("片假名答题将罗马字预览为片假名并保留原始输入", () => {
  const { form, input, preview, submissions, dispose } = setupInput("katakana");
  input.value = "pan";
  input.dispatchEvent(new Event("input"));
  assert.equal(preview.textContent, "パン");
  assert.equal(input.value, "pan");
  submit(form);
  assert.deepEqual(submissions, [{ raw: "pan", kana: "パン" }]);

  input.value = "su-pa-";
  input.dispatchEvent(new Event("input"));
  assert.equal(preview.textContent, "スーパー");
  submit(form);
  assert.deepEqual(submissions.at(-1), { raw: "su-pa-", kana: "スーパー" });

  input.value = "スーパー";
  input.dispatchEvent(new Event("input"));
  assert.equal(preview.textContent, "スーパー");
  submit(form);
  assert.deepEqual(submissions.at(-1), { raw: "スーパー", kana: "スーパー" });
  dispose();
});

test("单独键入拨音 n 时立即预览，继续键入时仍按完整罗马字转换", () => {
  for (const [script, nasal, na, wo] of [
    [undefined, "ん", "な", "を"],
    ["katakana", "ン", "ナ", "ヲ"],
  ] as const) {
    const { form, input, preview, submissions, dispose } = setupInput(script);
    input.value = "n";
    input.dispatchEvent(new Event("input"));
    assert.equal(preview.textContent, nasal);
    assert.equal(input.value, "n");
    submit(form);
    assert.deepEqual(submissions, [{ raw: "n", kana: nasal }]);

    for (const [raw, expected] of [["N", nasal], ["na", na], ["wo", wo]]) {
      input.value = raw;
      input.dispatchEvent(new Event("input"));
      assert.equal(preview.textContent, expected);
    }
    dispose();
  }
});

test("键入 nin 或 ninn 后，平假名和片假名答题框提交与预览相符", () => {
  for (const [script, expected] of [[undefined, "にん"], ["katakana", "ニン"]] as const) {
    const { form, input, preview, submissions, dispose } = setupInput(script);
    for (const raw of ["nin", "ninn"]) {
      input.value = raw;
      input.dispatchEvent(new Event("input"));
      assert.equal(preview.textContent, expected);
      assert.equal(submit(form), false);
      assert.deepEqual(submissions.at(-1), { raw, kana: expected });
    }
    dispose();
  }
});

test("继续键入时重新转写完整输入，并保留词中的拨音", () => {
  const { form, input, preview, submissions, dispose } = setupInput();
  for (const [raw, expected] of [
    ["ni", "に"], ["nin", "にん"], ["nina", "にな"], ["ninau", "になう"],
    ["san", "さん"], ["sann", "さん"], ["sanni", "さんに"], ["sannin", "さんにん"], ["sanninn", "さんにん"],
  ]) {
    input.value = raw;
    input.dispatchEvent(new Event("input"));
    assert.equal(preview.textContent, expected, raw);
    assert.equal(input.value, raw);
  }
  assert.equal(submissions.length, 0);
  submit(form);
  assert.deepEqual(submissions, [{ raw: "sanninn", kana: "さんにん" }]);
  dispose();
});

test("组字确认期间拒绝表单提交，结束后另一次回车可以提交", async () => {
  const { form, input, preview, submissions, dispose } = setupInput();
  input.dispatchEvent(new Event("compositionstart"));
  input.value = "候補";
  input.dispatchEvent(new Event("input"));
  assert.equal(preview.textContent, "");
  assert.equal(pressEnter(form, { isComposing: true }).defaultPrevented, false);
  submit(form);
  input.dispatchEvent(new Event("compositionend"));
  assert.equal(preview.textContent, "候補");
  submit(form);
  assert.equal(submissions.length, 0);

  await setTimeout(0);
  pressEnter(form);
  submit(form);
  assert.deepEqual(submissions, [{ raw: "候補", kana: "候補" }]);
  dispose();
});

test("compositionend 先到的 Safari 回车仍由 229 拦截", async () => {
  const { form, input, submissions, dispose } = setupInput();
  input.dispatchEvent(new Event("compositionstart"));
  input.value = "日本";
  input.dispatchEvent(new Event("compositionend"));
  await setTimeout(0);
  pressEnter(form, { keyCode: 229 });
  submit(form);
  assert.equal(submissions.length, 0);

  await setTimeout(0);
  submit(form);
  assert.deepEqual(submissions, [{ raw: "日本", kana: "日本" }]);
  dispose();
});

test("拨音预览仅用键入内容提示切分，保留原文并兼容手机引号", () => {
  const { input, preview, guide, form, submissions, dispose } = setupInput();
  for (const keys of ["manichi", "mannichi"]) {
    input.value = keys;
    input.dispatchEvent(new Event("input"));
    assert.equal(preview.textContent, keys === "manichi" ? "まにち" : "まんにち");
    assert.match(guide.textContent, /んい.*n'i/u);
    submit(form);
    assert.equal(submissions.at(-1)?.raw, keys);
  }
  input.dispatchEvent(new Event("compositionstart"));
  assert.equal(guide.textContent, "");
  input.value = "man'ichi";
  input.dispatchEvent(new Event("compositionend"));
  assert.equal(guide.textContent, "");
  assert.equal(preview.textContent, "まんいち");
  for (const keys of ["man’ichi", "man‘ichi", "man＇ichi"]) {
    assert.equal(transliterateJapaneseInput(keys), "まんいち");
  }
  dispose();
});
