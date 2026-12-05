import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { type TestContext } from "node:test";
import { readAdvancedVocabularySupplement, readApprovedAdvancedSupplements } from "../tools/advanced-course-sources.ts";

const draft = `# N2-X01 补充词汇

## 逐条处置

| 来源 ID | 词形 | 读音 | 本批处置 | 落点或依据 |
| --- | --- | --- | --- | --- |
| 1234567890 | 余る | あまる | 新增送审 | N2-X01-V01 |
| abcdef0123 | 預かる | あずかる | 新增送审 | N2-X01-V02 |
| 0000000000 | 温泉 | おんせん | 建议复用 | 下级已有 |

## 送审词卡

### L01 数量

| 教学号 | 来源 ID | 词形 | 读音 | 词性 | 优先级 | 卡型 | 义项 | 搭配或提醒 | 日文例句 | 假名 | 中文 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| N2-X01-V01 | 1234567890 | 余る | あまる | 五段・自动词 | 常规 | 简卡 | 剩余 | — | — | — | — |

### L02 接待

| 教学号 | 来源 ID | 词形 | 读音 | 词性 | 优先级 | 卡型 | 义项 | 搭配或提醒 | 日文例句 | 假名 | 中文 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| N2-X01-V02 | abcdef0123 | 預かる | あずかる | 五段・他动词 | 优先 | 语境卡 | 代为保管 | 荷物を預かる | 受付で荷物を預かります。 | うけつけでにもつをあずかります。 | 前台可以代为保管行李。 |

## 送审练习

| 题号 | 教学号 | 题型 | 题面与选项 | 正答及接受写法 | 作答反馈 |
| --- | --- | --- | --- | --- | --- |
| N2-X01-Q01 | N2-X01-V01 | 读音 | 「余る」怎么读？ | あまる | 「余る」读作「あまる」。 |
| N2-X01-Q02 | N2-X01-V02 | 选义 | 「荷物を預かります。」是什么意思？ A 请拿行李　B 代为保管行李　C 可以使用行李 | B | 接待方代为保管。 |
`;

const source = "docs/content-staging/n2/supplements/vocab-01.md";
const inventory = "docs/content-staging/n2/vocab/01.md";
const approvals = "docs/content-staging/n2/supplements/approved.json";
const receipt = "docs/reviews/test-only-fixture.md";

function fixture(context: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "curve-advanced-supplement-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  function write(file: string, content: string) {
    const path = join(root, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
  write(source, draft);
  write(inventory, `# 词汇候选

| 来源 ID | 词形 | 读音 |
| --- | --- | --- |
| 1234567890 | 余る | あまる |
| abcdef0123 | 預かる | あずかる |
| 0000000000 | 温泉 | おんせん |
`);
  return { root, write };
}

test("增补稿须覆盖原册所有来源编号，且所选卡与练习可进入同一稳定课次", (context) => {
  const { root, write } = fixture(context);
  const module = readAdvancedVocabularySupplement("N2", "01", root);
  assert.deepEqual(module.lessons.map(({ id }) => id), ["N2-X01-L01", "N2-X01-L02"]);
  assert.deepEqual(module.vocabulary.map(({ sourceIds }) => sourceIds), [["1234567890"], ["abcdef0123"]]);
  assert.equal(module.questions[1].lessonId, "N2-X01-L02");
  assert.deepEqual(module.questions[1].expected, ["B"]);
  write(source, draft.replace("| 0000000000 | 温泉 | おんせん | 建议复用 | 下级已有 |\n", ""));
  assert.throws(() => readAdvancedVocabularySupplement("N2", "01", root), /来源编号/u);
  write(source, draft.replace("N2-X01-Q02 | N2-X01-V02", "N2-X01-Q02 | N2-X01-V78"));
  assert.throws(() => readAdvancedVocabularySupplement("N2", "01", root), /未知教学目标/u);
});

test("草稿默认隔离，收到并登记确切外审回执后才纳入课包", (context) => {
  const { root, write } = fixture(context);
  assert.deepEqual(readApprovedAdvancedSupplements("N2", root), []);
  const digest = (body: string) => createHash("sha256").update(body).digest("hex");
  const review = "# 测试夹具中的外审回执\n";
  write(approvals, JSON.stringify([{ volume: "01", receipt, sourceSha256: digest(draft), receiptSha256: digest(review) }]));
  assert.throws(() => readApprovedAdvancedSupplements("N2", root), /回执/u);
  write(receipt, review);
  write(source, draft.replaceAll("\n", "\r\n"));
  assert.equal(readApprovedAdvancedSupplements("N2", root)[0].receipt, receipt);
  write(source, draft.replace("剩余", "多出来"));
  assert.throws(() => readApprovedAdvancedSupplements("N2", root), /稿本摘要/u);
});
