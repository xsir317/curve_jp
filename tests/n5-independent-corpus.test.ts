import assert from "node:assert/strict";
import { test } from "node:test";
import { loadContent } from "../src/content/load.ts";
import { createN5Segmenter } from "../src/content/n5-segmentation.ts";
import { evaluateIndependentCorpus, selectIndependentSentences } from "../src/content/n5-independent-corpus.ts";

test("独立语料按原句位置比较重复词，不把读法候选当作范围内", () => {
  const report = evaluateIndependentCorpus([{
    id: "test-s1",
    text: "ここ、ここ。",
    tokens: [
      { surface: "ここ", lemma: "此処", upos: "PRON" },
      { surface: "、", lemma: "、", upos: "PUNCT" },
      { surface: "ここ", lemma: "此処", upos: "PRON" },
      { surface: "。", lemma: "。", upos: "PUNCT" },
    ],
    words: [{ surface: "ここ", position: 1, scope: "in" }, { surface: "ここ", position: 4, scope: "in" }],
    grammar: [],
  }], () => [
    { surface: "ここ", lemma: "ここ", position: 1, pos: "名詞", status: "listed", candidateForms: [], candidateIds: [] },
    { surface: "ここ", lemma: "ここ", position: 4, pos: "名詞", status: "reading", candidateForms: ["此処"], candidateIds: [] },
  ]);

  assert.deepEqual(report.summary.alignment, { reference: 2, surface: 2, lemma: 0 });
  assert.deepEqual(report.summary.lexical.in, { listed: 1, outside: 0, unresolved: 1 });
  assert.deepEqual(report.samples[0].lexical.map(({ position, observed }) => [position, observed]), [[1, "listed"], [4, "reading"]]);
});

test("对照标注明确报告词表误报、漏报及单独的人工语法判断", () => {
  const report = evaluateIndependentCorpus([{
    id: "test-s2",
    text: "若い学生がいる",
    tokens: [
      { surface: "若い", lemma: "若い", upos: "ADJ" },
      { surface: "学生", lemma: "学生", upos: "NOUN" },
      { surface: "が", lemma: "が", upos: "ADP" },
      { surface: "いる", lemma: "居る", upos: "VERB" },
    ],
    words: [{ surface: "若い", position: 1, scope: "out" }, { surface: "学生", position: 3, scope: "in" }],
    grammar: [{ surface: "がいる", usage: "存在（有生）", scope: "in" }],
  }], () => [
    { surface: "若い", lemma: "若い", position: 1, pos: "形容詞", status: "listed", candidateForms: [], candidateIds: [] },
    { surface: "学生", lemma: "学生", position: 3, pos: "名詞", status: "outside", candidateForms: [], candidateIds: [] },
  ]);

  assert.deepEqual(report.summary.lexical, {
    in: { listed: 0, outside: 1, unresolved: 0 },
    out: { listed: 1, outside: 0, unresolved: 0 },
  });
  assert.deepEqual(report.summary.grammar, { in: 1, out: 0 });
  assert.deepEqual(report.samples[0].grammar, [{ surface: "がいる", usage: "存在（有生）", scope: "in" }]);
});

test("按 UD 编号读取参考分词，教学词标注可跨多个参考词", async () => {
  const catalog = loadContent();
  const source = [
    "# sent_id = test-s1000", "# text = 誕生日。",
    "1\t誕生\t誕生\tNOUN", "2\t日\t日\tNOUN", "3\t。\t。\tPUNCT", "",
    "# sent_id = test-s1001", "# text = 他の例。", "",
  ].join("\n");
  const annotation = {
    id: "test-s1000", words: [{ surface: "誕生日", position: 1, scope: "in" as const }], grammar: [],
  };
  const corpus = selectIndependentSentences(source, [annotation]);
  assert.deepEqual(corpus.map(({ text }) => text), ["誕生日。"]);
  assert.throws(() => selectIndependentSentences(source, [annotation, annotation]), /重复编号/);
  assert.throws(() => selectIndependentSentences(source, [{ ...annotation, id: "test-s1002" }]), /缺少独立语料 test-s1002/);
  assert.throws(() => selectIndependentSentences(source, [{ ...annotation, words: [{ ...annotation.words[0], position: 2 }] }]),
    /词汇标注位置/);

  const report = evaluateIndependentCorpus(corpus, await createN5Segmenter(catalog));
  assert.deepEqual(report.summary.alignment, { reference: 2, surface: 2, lemma: 2 });
  assert.deepEqual(report.summary.lexical.in, { listed: 0, outside: 0, unresolved: 1 });
  assert.equal(report.samples[0].lexical[0].observed, "unmatched");
});
