import assert from "node:assert/strict";
import { stripVTControlCharacters } from "node:util";

// Derive expected evidence from the displayed steps, independently of the grading flags.
export class ReviewTrace {
  readonly #shown = new Set<string>();
  readonly #expected = new Map<string, boolean>();
  seconds = 0;
  guided = 0;

  nextSession() {
    this.#shown.clear();
    this.seconds = 0;
  }

  preview(cardId: string) {
    assert.ok(cardId);
    this.#shown.add(cardId);
    this.seconds += 12;
  }

  answer(attemptId: string, cardId: string, seconds: number) {
    assert.ok(cardId && seconds > 0);
    assert.ok(!this.#expected.has(attemptId), "重复作答编号 " + attemptId);
    const guided = this.#shown.has(cardId);
    this.#expected.set(attemptId, guided);
    if (guided) this.guided++;
    this.seconds += seconds;
  }

  verify(attempts: readonly { attemptId: string; strength: string | null; reviewDue: boolean }[]) {
    const pending = new Map(this.#expected);
    assert.ok(pending.size, "未演练复习");
    for (const attempt of attempts) {
      if (!attempt.reviewDue) continue;
      const guided = pending.get(attempt.attemptId);
      assert.notEqual(guided, undefined, "重复或意外的复习记录 " + attempt.attemptId);
      assert.equal(attempt.strength, guided ? "weak" : "strong",
        (guided ? "提示后" : "独立") + "作答证据不符 " + attempt.attemptId);
      pending.delete(attempt.attemptId);
    }
    assert.equal(pending.size, 0, "缺少复习作答记录");
  }
}

export function verifyTestSummary(text: string) {
  const totals = new Map([...stripVTControlCharacters(text).matchAll(/^ℹ (tests|pass|fail|skipped|todo) (\d+)\s*$/gmu)]
    .map(([, name, count]) => [name, Number(count)]));
  assert.ok(totals.get("tests"), "没有完整的测试统计");
  for (const key of ["fail", "skipped", "todo"]) assert.equal(totals.get(key), 0, key);
  assert.equal(totals.get("pass"), totals.get("tests"));
}
