import assert from "node:assert/strict";
import test from "node:test";
import { applyReviewedQuestion } from "../tools/reviewed-questions.ts";
import { readApprovedAdvancedSupplements } from "../tools/advanced-course-sources.ts";
import { addElective } from "../tools/build-advanced-electives.ts";

test("选修词义题保留词卡原义，使用审定选项及对应反馈", () => {
  const { card, question } = addElective("N1", { source: "sample", sourceId: "57119864ae",
    form: "外科", reading: "げか", pos: "名词", meaning: "外科", practice: "词义识别", reminder: "" },
    ["甲", "乙", "外科", "丁"], "original", []);
  assert.equal(card.explanation, "外科");
  assert.deepEqual(question.accepted, ["以手术治疗为主的科室"]);
  assert.equal(question.options?.[2], question.accepted[0]);
  assert.equal(question.feedback, "「外科」在这里指以手术治疗为主的科室。");
});

test("六册增补题按原题号和正确选项位置采用定稿", () => {
  const modules = (["N1", "N2"] as const).flatMap(level => readApprovedAdvancedSupplements(level));
  const questions = new Map(modules.flatMap(m => m.questions.map(q => [q.id, q] as const)));
  for (const [id, letter, answer] of [
    ["N2-X04-Q06", "A", "到一楼大厅会合"], ["N1-X03-Q12", "B", "偷看别人的答案"],
    ["N2-X01-Q11", "A", "还剩五张"], ["N2-X02-Q10", "A", "前后两班的时间差"],
    ["N2-X05-Q12", "B", "思います"], ["N2-X08-Q11", "C", "原先定好的安排"],
  ]) {
    const q = questions.get(id)!;
    assert.deepEqual(q.expected, [letter], id);
    assert.equal(q.options.find(o => o.id === letter)?.text, answer, id);
  }
});

test("N3 定稿不再抽取旧干扰项，读音若与定稿冲突则停止", () => {
  const base = { cardId: "card.n3.a80b19470d", item: "w.n3.a80b19470d", prompt: "原题", feedback: "原反馈" };
  const q = applyReviewedQuestion({ ...base, id: "n3-a80b19470d-01", dimension: "知义", kind: "choice",
    accepted: ["汽车"], distractors: ["海外", "结账", "外交", "外出"], options: ["海外", "结账", "外交", "汽车"] });
  assert.equal(q.distractors, undefined);
  assert.deepEqual(q.options, ["火车", "轮船", "飞机", "汽车"]);
  assert.throws(() => applyReviewedQuestion({ ...base, id: "n3-1e21784548-02", dimension: "读音", kind: "reading",
    accepted: ["らい"] }), /判分与定稿不符/u);
});
