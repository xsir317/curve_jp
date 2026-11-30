import assert from "node:assert/strict";
import { test } from "node:test";
import { buildKanaChart } from "../src/app/kana/chart-data.ts";
import { loadContent } from "../src/content/load.ts";

test("五十音图有 46 个清音和拨音、20 个浊音及 5 个半浊音", () => {
  const chart = buildKanaChart(loadContent().knowledgePoints);
  const basic = chart.basic.flatMap(({ cells }) => cells).filter((cell) => cell !== null);
  const marked = chart.marked.flatMap(({ cells }) => cells).filter((cell) => cell !== null);
  const forms = [...basic, ...marked, chart.nasal];

  assert.equal(basic.length, 45);
  assert.equal(chart.nasal.hiragana, "ん");
  assert.equal(marked.length, 25);
  assert.equal(new Set(forms.map(({ hiragana }) => hiragana)).size, 71);
  assert.equal(new Set(forms.map(({ katakana }) => katakana)).size, 71);
  assert.ok(forms.every(({ audio }) => /^\/audio\/kana\/cosyvoice-u[0-9a-f]+(?:-r[1-9]\d*)?\.mp3$/.test(audio)));
  for (const [kana, file] of [["え", "u3048-r2"], ["お", "u304a-r2"], ["へ", "u3078-r3"]]) {
    assert.equal(forms.find(({ hiragana }) => hiragana === kana)?.audio, `/audio/kana/cosyvoice-${file}.mp3`);
  }
  assert.deepEqual(chart.basic.find(({ heading }) => heading === "や行")?.cells.map((cell) => cell?.hiragana ?? null),
    ["や", null, "ゆ", null, "よ"]);
  assert.deepEqual(chart.basic.find(({ heading }) => heading === "わ行")?.cells.map((cell) => cell?.hiragana ?? null),
    ["わ", null, null, null, "を"]);
});

test("图表分别保留两种字形的来源，并展示带符号假名的基础字源", () => {
  const { basic, marked, nasal } = buildKanaChart(loadContent().knowledgePoints);
  assert.deepEqual(basic[0].cells[0], {
    hiragana: "あ", katakana: "ア", reading: "a", hiraganaOrigin: "安", katakanaOrigin: "阿",
    audio: "/audio/kana/cosyvoice-u3042.mp3",
  });
  assert.equal(marked[0].cells[0]?.hiragana, "が");
  assert.equal(marked[0].cells[0]?.hiraganaOrigin, "加");
  assert.equal(marked[0].cells[0]?.katakanaOrigin, "加");
  assert.equal(marked[4].cells[0]?.hiraganaOrigin, "波");
  assert.equal(marked[4].cells[0]?.katakanaOrigin, "八");
  assert.match(nasal.katakanaOrigin, /异说/);
});
