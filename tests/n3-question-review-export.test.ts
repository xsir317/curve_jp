import assert from "node:assert/strict";
import { test } from "node:test";
import type { N3Course, N3Question } from "../src/domain/n4-study.ts";
import { buildN3QuestionRevisionMarkdown } from "../tools/export-n3-question-review.ts";

function question(id: string, overrides: Partial<N3Question> = {}): N3Question {
  return { id, cardId: "card.n3.word", item: "w.n3.word", kind: "text", dimension: "读音",
    prompt: "词义线索", accepted: ["まことに"], feedback: "正确读法是「まことに」。", ...overrides };
}

function course(version: string, questions: N3Question[]): N3Course {
  return { version, modules: [{ id: "N3-M01", title: "试题模块", lessons: [{ id: "N3-M01-L01", title: "试题课",
    cards: [{ id: "card.n3.word", kind: "vocabulary", title: "誠に", explanation: "诚然", examples: [] }], questions,
  }] }] };
}

test("N3 复核对照只列实际修订并保留换号前的题目身份", () => {
  const stable = question("unchanged", { item: "w.n3.unchanged" });
  const before = question("n3-n3-local-makoto", { prompt: "旧线索；本卡备忘" });
  const after = question("n3-reviewed-makoto", { prompt: "诚然 | 实在\n礼貌用语" });
  const report = buildN3QuestionRevisionMarkdown(course("r2-digest", [stable, before]),
    course("r3-digest", [stable, after]), new Map([[after.id, "docs/source.md:187"]]), "r3-batch");

  assert.match(report, /r2-digest/u);
  assert.match(report, /r3-digest/u);
  assert.match(report, /r3-batch/u);
  assert.match(report, /修订 1 道，新增 0 道，移除 0 道/u);
  assert.match(report, /题号／题干/u);
  assert.match(report, /n3-reviewed-makoto/u);
  assert.match(report, /n3-n3-local-makoto/u);
  assert.match(report, /诚然 \\\| 实在<br>礼貌用语/u);
  assert.match(report, /接受答案：まことに/u);
  assert.match(report, /旧线索；本卡备忘/u);
  assert.match(report, /docs\/source\.md:187/u);
  assert.doesNotMatch(report, /unchanged/u);
});

test("N3 对照包含只改动态候选的题，并明确记录没有配对的增删", () => {
  const meaning = question("meaning", { kind: "choice", dimension: "知义", accepted: ["诚然"],
    distractors: ["一方", "宁可", "的确；编写备注", "分外"] });
  const revised = { ...meaning, distractors: ["一方", "宁可", "赶紧", "分外"] };
  const removed = question("removed", { item: "w.n3.retired" });
  const added = question("added", { item: "w.n3.new" });
  const report = buildN3QuestionRevisionMarkdown(course("r2", [meaning, removed]), course("r3", [revised, added]),
    new Map([[revised.id, "word1.md:9"], [added.id, "word2.md:4"]]), "batch");

  assert.match(report, /修订 1 道，新增 1 道，移除 1 道/u);
  assert.match(report, /动态干扰项池：一方／宁可／赶紧／分外/u);
  assert.match(report, /动态干扰项池：一方／宁可／的确；编写备注／分外/u);
  assert.match(report, /\| added \| 新增 \|/u);
  assert.match(report, /\| removed \|/u);
});

test("后续题库补审可明确标注已经复核的基线和新候选", () => {
  const old = question("n3-same");
  const updated = { ...old, feedback: "这里读作「まことに」。" };
  const report = buildN3QuestionRevisionMarkdown(course("original", [old]), course("candidate", [updated]),
    new Map([[updated.id, "word.md:4"]]), "batch", { baseline: "r3", candidate: "r4" });
  assert.match(report, /r3 对照版本 `original`。r4 候选版本 `candidate`/u);
  assert.match(report, /r4 候选题面、判分与反馈 \| r3 变动前内容/u);
});
