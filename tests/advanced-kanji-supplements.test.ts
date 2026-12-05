import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { type TestContext } from "node:test";
import { readAdvancedKanjiSupplement, readApprovedAdvancedSupplements } from "../tools/advanced-course-sources.ts";

const registry = "docs/content-staging/n2/supplements/approved.json";
const receipt = "docs/reviews/test-kanji-supplement.md";
const kanjiSource = "docs/content-staging/n2/supplements/kanji-01.md";
const kanjiInventory = "docs/content-staging/n2/kanji/01.md";
const vocabularySource = "docs/content-staging/n2/supplements/vocab-01.md";
const vocabularyInventory = "docs/content-staging/n2/vocab/01.md";
const lessonTable = [
  "| 复核号 | 课次 | 字形 | 拟教读音 | 例词与词内读音 | 课内用法与辨析 | 来源或复用线索 | 首轮外审 | 差异复审 |",
  "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
].join("\n");
const kanji = `# N2-K01 告示认读

## 拟教汉字读音

### L01 入场

${lessonTable}
| N2-K01-K01 | L01 | 券 | 音读 けん | 入場券（にゅうじょうけん） | 门票 | 原册 | 正确 | — |

### L02 馆内

${lessonTable}
| N2-K01-K02 | L02 | 禁 | 音读 きん | 禁煙（きんえん） | 禁止吸烟 | 原册 | 正确 | |

### L03 报告

${lessonTable}
| N2-K01-K03 | L03 | 層 | 音读 そう | 年齢層（ねんれいそう） | 年龄群体 | 原册 | 正确 | 正确 |

## 送审练习

| 题号 | 目标 | 题型 | 题面与选项 | 正答及接受写法 | 作答反馈 |
| --- | --- | --- | --- | --- | --- |
| N2-K01-Q01 | N2-K01-K01 | 读音选择 | 选择「入場券」的读音。 A にゅうじょうけん　B にゅうしょうけん | A | 门票读「にゅうじょうけん」。 |
| N2-K01-Q02 | N2-K01-K02 | 读音 | 写出「禁煙」的读音。 | きんえん | 「禁煙」读「きんえん」。 |
| N2-K01-Q03 | N2-K01-K03 | 读音 | 写出「年齢層」的读音。 | ねんれいそう | 「年齢層」读「ねんれいそう」。 |

## 逐字处置

| 来源字形 | 源音读 | 源训读 | 本批处置 | 落点或复核建议 |
| --- | --- | --- | --- | --- |
| 券 | ケン | — | 新增送审 | N2-K01-K01 |
| 禁 | キン | — | 新增送审 | N2-K01-K02 |
| 層 | ソウ | — | 新增送审 | N2-K01-K03 |
| 改 | カイ | あらた.める | 按整词待排 | 等报告场景 |
`;
const vocabulary = `# N2-X01 补充词汇

### L01 数量

| 教学号 | 来源 ID | 词形 | 读音 | 词性 | 优先级 | 卡型 | 义项 | 搭配或提醒 | 日文例句 | 假名 | 中文 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| N2-X01-V01 | 1234567890 | 余る | あまる | 五段・自动词 | 常规 | 简卡 | 剩余 | — | — | — | — |

## 送审练习

| 题号 | 教学号 | 题型 | 题面与选项 | 正答及接受写法 | 作答反馈 |
| --- | --- | --- | --- | --- | --- |
| N2-X01-Q01 | N2-X01-V01 | 读音 | 「余る」怎么读？ | あまる | 「余る」读作「あまる」。 |

## 逐条处置

| 来源 ID | 词形 | 读音 | 本批处置 | 落点或依据 |
| --- | --- | --- | --- | --- |
| 1234567890 | 余る | あまる | 新增送审 | N2-X01-V01 |
`;

function fixture(context: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "curve-kanji-supplement-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  function write(file: string, content: string) {
    const path = join(root, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
  write(kanjiSource, kanji);
  write(kanjiInventory, `# 原册

| 来源字形 | 源音读 | 源训读 | 下级同字 | 复核状态 | 复核意见 |
| --- | --- | --- | --- | --- | --- |
| 券 | ケン | — | — | 正确 | — |
| 禁 | キン | — | — | 正确 | — |
| 層 | ソウ | — | — | 正确 | — |
| 改 | カイ | あらた.める | — | 正确 | — |
`);
  write(vocabularySource, vocabulary);
  write(vocabularyInventory, `# 原册

| 来源 ID | 词形 | 读音 |
| --- | --- | --- |
| 1234567890 | 余る | あまる |
`);
  return { root, write };
}

test("汉字增补逐字核对来源并保留整词题与稳定课次", (context) => {
  const { root, write } = fixture(context);
  const module = readAdvancedKanjiSupplement("N2", "01", root);
  assert.deepEqual(module.lessons.map(({ id }) => id), ["N2-K01-L01", "N2-K01-L02", "N2-K01-L03"]);
  assert.deepEqual(module.kanji[0].examples, [{ form: "入場券", reading: "にゅうじょうけん" }]);
  assert.deepEqual(module.questions[0].targetIds, ["N2-K01-K01"]);
  assert.deepEqual(module.questions[1].expected, ["きんえん"]);
  assert.equal(module.questions[1].lessonId, "N2-K01-L02");
  write(kanjiSource, kanji.replace("| 改 | カイ | あらた.める | 按整词待排 | 等报告场景 |\n", ""));
  assert.throws(() => readAdvancedKanjiSupplement("N2", "01", root), /未覆盖/u);
  write(kanjiSource, kanji.replace("| 改 | カイ | あらた.める |", "| 改 | カイ | あらた.まる |"));
  assert.throws(() => readAdvancedKanjiSupplement("N2", "01", root), /来源字形.*读法/u);
  write(kanjiSource, kanji.replace("| 禁 | キン | — | 新增送审 |", "| 禁 | キン | — | 按整词待排 |"));
  assert.throws(() => readAdvancedKanjiSupplement("N2", "01", root), /未对应新增送审/u);
  write(kanjiSource, kanji.replace("| N2-K01-Q02 | N2-K01-K02 |", "| N2-K01-Q02 | N2-K01-K99 |"));
  assert.throws(() => readAdvancedKanjiSupplement("N2", "01", root), /未知教学目标/u);
});

test("未审汉字可检查草稿，登记后仍须通过回执、读音卡复核和稿本校验", (context) => {
  const { root, write } = fixture(context);
  const pending = kanji.replace("| 正确 | — |", "| — | — |");
  const ambiguous = kanji.replace("| 正确 | — |", "| 正确 | 待讨论 |");
  const review = "# 测试用回执\n";
  const digest = (body: string) => createHash("sha256").update(body).digest("hex");
  const entry = (body: string) => ({ volume: "01", receipt, sourceSha256: digest(body), receiptSha256: digest(review) });
  const register = (body: string) => write(registry, JSON.stringify([{ ...entry(body), kind: "kanji" }, entry(vocabulary)]));

  write(kanjiSource, pending);
  assert.equal(readAdvancedKanjiSupplement("N2", "01", root, { allowPending: true }).kanji.length, 3);
  assert.deepEqual(readApprovedAdvancedSupplements("N2", root), []);
  register(pending);
  assert.throws(() => readApprovedAdvancedSupplements("N2", root), /回执/u);
  write(receipt, review);
  assert.throws(() => readApprovedAdvancedSupplements("N2", root), /复核结论不符/u);
  write(kanjiSource, ambiguous);
  register(ambiguous);
  assert.throws(() => readApprovedAdvancedSupplements("N2", root), /复核结论不符/u);
  write(kanjiSource, kanji);
  register(kanji);
  const modules = readApprovedAdvancedSupplements("N2", root);
  assert.deepEqual(modules.map(({ id }) => id), ["N2-X01", "N2-K01"]);
  assert.ok(modules.every((module) => module.receipt === receipt));
  write(registry, JSON.stringify([{ ...entry(kanji), kind: "kanji" }, { ...entry(kanji), kind: "kanji" }]));
  assert.throws(() => readApprovedAdvancedSupplements("N2", root), /重复册次/u);
  register(kanji);
  write(kanjiSource, `${kanji}添了一行\n`);
  assert.throws(() => readApprovedAdvancedSupplements("N2", root), /外审稿本摘要不符/u);
});
