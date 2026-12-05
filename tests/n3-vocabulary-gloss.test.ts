import assert from "node:assert/strict";
import test from "node:test";
import { selectFormalReviewChoices } from "../src/domain/formal-review-evidence.ts";
import { buildFullN3Content, readFullN3Sources } from "../tools/build-n3-course.ts";

const { course } = buildFullN3Content(readFullN3Sources());
const questions = course.modules.flatMap(({ lessons }) => lessons.flatMap(({ questions }) => questions));
const byId = new Map(questions.map((question) => [question.id, question]));

test("N3 读音线索与辨义正解只显示义项，反馈补充目标词的实际用法", () => {
  const fueReading = byId.get("n3-0dbafbe052-02")!;
  assert.equal(fueReading.prompt.split("\n")[1], "吹奏发声的器物");
  assert.deepEqual(fueReading.accepted, ["ふえ"]);
  assert.match(fueReading.feedback, /裁判用哨/u);
  assert.doesNotMatch(fueReading.feedback, /本卡/u);
  const fueMeaning = byId.get("n3-0dbafbe052-01")!;
  assert.deepEqual(fueMeaning.accepted, ["吹奏发声的器物"]);
  assert.equal(fueMeaning.options?.filter((option) => fueMeaning.accepted.includes(option)).length, 1);
  assert.match(fueMeaning.feedback, /裁判用哨/u);
  assert.doesNotMatch(fueMeaning.feedback, /本卡/u);

  const skate = byId.get("n3-69257fa105-01")!;
  assert.deepEqual(skate.accepted, ["在冰上滑行的运动"]);
  const reach = byId.get("n3-356b9404ce-01")!;
  assert.deepEqual(reach.accepted, ["达到某个数量或程度；用「〜に達する」"]);
  const now = byId.get("n3-3030916eee-01")!;
  assert.deepEqual(now.accepted, ["当前；常用于说明或公告"]);
  assert.equal(byId.get("n3-3030916eee-02")!.prompt.split("\n")[1], now.accepted[0]);

  const japan = byId.get("n3-831bd5addd-02")!;
  assert.deepEqual(japan.accepted, ["にっぽん", "にほん"]);
  const clue = japan.prompt.split("\n").slice(1).join("\n");
  assert.ok(clue.startsWith("日本"));
  assert.ok(japan.accepted.every((answer) => !clue.includes(answer)));
});

test("N3 动态干扰项使用清理过的义项并保留有意义的分号", () => {
  const question = byId.get("n3-29899828b1-01")!;
  const picks = Array.from({ length: question.distractors!.length }, (_, index) =>
    selectFormalReviewChoices(question, (length) => index % length)!);
  assert.ok(question.distractors!.includes("留下的记忆"));
  assert.ok(question.distractors!.includes("当前；常用于说明或公告"));
  for (const options of picks) {
    assert.equal(new Set(options).size, 4);
    assert.equal(options.filter((option) => question.accepted.includes(option)).length, 1);
    assert.ok(options.every((option) => !option.includes("先教名词义")));
  }
});

test("「期間」的动态干扰项限定在容易混淆的时间表达", () => {
  const question = byId.get("n3-c18796bfd9-01")!;
  assert.deepEqual(question.accepted, ["有起止范围的一段时间"]);
  assert.deepEqual(new Set(question.distractors), new Set([
    "当前；常用于说明或公告", "说到的过去那个时候", "正进行某件事的时候",
    "把原定时间推迟", "过了一阵之后；用于叙述后续发展",
    "极短的一刹那", "相继发生，一个接着一个",
  ]));
});

test("N3 不在同一辨义题中使用「大半」和「大部分」的重叠义项", () => {
  const majority = byId.get("n3-52049336a2-01")!;
  const most = byId.get("n3-637071aa35-01")!;
  assert.deepEqual(majority.accepted, ["大半，超过半数的多数部分"]);
  assert.deepEqual(most.accepted, ["大部分；整体中占多数的部分"]);
  for (const question of questions) {
    if (question.dimension !== "知义") continue;
    const labels = new Set([...question.accepted, ...question.options ?? [], ...question.distractors ?? []]);
    const overlapping = [...majority.accepted, ...most.accepted].filter((meaning) => labels.has(meaning));
    assert.ok(overlapping.length <= 1, `${question.id}: ${overlapping.join(" ／ ")}`);
  }
});

test("全量 N3 词汇读音线索、辨义正解与候选干扰项没有编写备注", () => {
  const editorialNote = /(?:^|[；;。，,\n])\s*(?:本卡|先教|此处指|这里(?:读|指)|此义(?:也)?写)/u;
  for (const question of questions) {
    if (!question.item.startsWith("w.")) continue;
    const publicTexts = question.dimension === "读音" ? [question.prompt] : question.dimension === "知义"
      ? [...question.accepted, ...question.options ?? [], ...question.distractors ?? []] : [];
    for (const text of publicTexts) assert.doesNotMatch(text, editorialNote, question.id);
  }
});

test("N3 知义正解和动态选项去掉末尾标点，保留句内标点及反馈原句", () => {
  const passage = byId.get("n3-a1d4ed495c-01")!;
  const gloss = "从某处经过。列车的「駅を通過する」指经过该站、直接开过去";
  assert.deepEqual(passage.accepted, [gloss]);
  assert.ok(passage.options?.includes(gloss));
  assert.ok(passage.distractors?.includes("余地"));
  assert.equal(passage.feedback, `${gloss}。`);
  const debt = byId.get("n3-0bd00cd76e-02")!;
  assert.equal(debt.prompt.split("\n")[1], "债务；借来而尚未还清的钱。");
  assert.match(debt.feedback, /债务；借来而尚未还清的钱。/u);
});

test("全量 N3 知义题在统一末尾标点后仍保留唯一正解和去重候选", () => {
  for (const { id, dimension, accepted, options, distractors } of questions) {
    if (dimension !== "知义" || !distractors) continue;
    for (const text of [...accepted, ...options ?? [], ...distractors]) {
      assert.doesNotMatch(text, /[。．.,，、；;：:！？!?]\s*$/u, id);
    }
    assert.equal(options?.filter((option) => accepted.includes(option)).length, 1, id);
    assert.equal(new Set(options).size, options?.length, id);
    assert.equal(new Set(distractors).size, distractors.length, id);
    assert.ok(distractors.every((option) => !accepted.includes(option)), id);
  }
});
