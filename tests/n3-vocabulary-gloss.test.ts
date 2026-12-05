import assert from "node:assert/strict";
import test from "node:test";
import { selectFormalReviewChoices } from "../src/domain/formal-review-evidence.ts";
import { buildFullN3Content, readFullN3Sources } from "../tools/build-n3-course.ts";

const { course } = buildFullN3Content(readFullN3Sources());
const questions = course.modules.flatMap(({ lessons }) => lessons.flatMap(({ questions }) => questions));
const byId = new Map(questions.map((question) => [question.id, question]));

test("N3 读音线索与辨义正解只显示义项，目标词的编写备注保留在反馈", () => {
  const fueReading = byId.get("n3-0dbafbe052-02")!;
  assert.equal(fueReading.prompt.split("\n")[1], "吹奏发声的器物");
  assert.deepEqual(fueReading.accepted, ["ふえ"]);
  assert.match(fueReading.feedback, /本卡指裁判用哨/u);
  const fueMeaning = byId.get("n3-0dbafbe052-01")!;
  assert.deepEqual(fueMeaning.accepted, ["吹奏发声的器物"]);
  assert.equal(fueMeaning.options?.filter((option) => fueMeaning.accepted.includes(option)).length, 1);
  assert.match(fueMeaning.feedback, /本卡指裁判用哨/u);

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
  ]));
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
