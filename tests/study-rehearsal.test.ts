import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { ReviewTrace, verifyTestSummary } from "../tools/study-rehearsal.ts";

test("演练按实际展示顺序核验独立与提示后作答，同一卡片只计一次展示时间", () => {
  const trace = new ReviewTrace();
  trace.answer("a", "card", 20);
  trace.preview("card");
  trace.answer("b", "card", 15);
  trace.answer("c", "card", 20);
  assert.equal(trace.seconds, 67);
  const attempts = [
    { attemptId: "a", strength: "strong", reviewDue: true },
    { attemptId: "b", strength: "weak", reviewDue: true },
    { attemptId: "c", strength: "weak", reviewDue: true },
  ];
  trace.verify(attempts);
  assert.throws(() => trace.verify(attempts.slice(1)), /缺少/);
  assert.throws(() => trace.verify([...attempts, attempts[0]]), /重复/);
  assert.throws(() => trace.verify(attempts.map(a => ({ ...a, strength: "strong" }))), /提示后/);
  assert.throws(() => trace.verify(attempts.map(a => ({ ...a, strength: "weak" }))), /独立/);
});

test("同一学员跨日再答同一题，只有当次先出现提示卡才算引导复习", () => {
  const trace = new ReviewTrace();
  trace.preview("a");
  trace.answer("1", "a", 15);
  trace.answer("2", "b", 20);
  trace.nextSession();
  trace.answer("3", "a", 15);
  trace.verify(["weak", "strong", "strong"].map((strength, i) => ({ strength, reviewDue: true, attemptId: String(i + 1) })));
});

test("联合验收拒绝空跑、失败和跳过的挂载测试", () => {
  const summary = "ℹ tests 3\nℹ pass 3\nℹ fail 0\nℹ skipped 0\nℹ todo 0\n";
  verifyTestSummary(summary);
  for (const text of ["", summary.replaceAll("3", "0"), summary.replace("skipped 0", "skipped 1"),
    summary.replace("pass 3", "pass 2"), summary.replace("fail 0", "fail 1")]) {
    assert.throws(() => verifyTestSummary(text));
  }
});

test("联合验收在启动演练前拒绝未知项目、缺失课包和漏配的对照包", () => {
  for (const [args, pattern] of [
    [["unknown"], /未知验收项/],
    [["n5"], /n5 缺少/],
    [["n3-revision"], /需要 --n3-baseline/],
  ] as const) {
    const result = spawnSync(process.execPath, ["tools/verify-study.ts", ".local/missing-rehearsal-fixture", ...args],
      { encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.match(result.stderr, pattern);
  }
});
