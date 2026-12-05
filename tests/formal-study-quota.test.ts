import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { isRateLimitError } from "../src/server/access-limits.ts";
import { openDatabase } from "../src/server/database.ts";
import { formalStudyRemaining, reserveFormalStudy } from "../src/server/formal-study-quota.ts";
import { saveFormalStudySession } from "../src/server/formal-study-store.ts";

const today = new Date("2026-12-04T15:59:59.500Z");
const tomorrow = new Date("2026-12-04T16:00:00Z");

function fixture(context: TestContext) {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  return database;
}

test("N5 和 N4 共用每位学员的 40 项新学额度，次日按北京时间恢复", (context) => {
  const database = fixture(context);
  database.exec("BEGIN IMMEDIATE");
  try {
    reserveFormalStudy(database, { user: "first", now: today, level: "N5", sessionId: "n5-plan", count: 27 });
    assert.equal(formalStudyRemaining(database, "first", today), 13);
    assert.throws(
      () => reserveFormalStudy(database, { user: "first", now: today, level: "N4", sessionId: "too-many", count: 14 }),
      (error) => isRateLimitError(error) && error.retryAfter === 1,
    );
    reserveFormalStudy(database, { user: "first", now: today, level: "N4", sessionId: "fits", count: 13 });
    reserveFormalStudy(database, { user: "first", now: today, level: "N5", sessionId: "review-only", count: 0 });
    database.exec("COMMIT");
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
  assert.equal(formalStudyRemaining(database, "first", today), 0);
  assert.equal(formalStudyRemaining(database, "second", today), 40);
  assert.equal(formalStudyRemaining(database, "first", tomorrow), 40);
  assert.equal(database.prepare("SELECT count(*) AS n FROM formal_study_allocations WHERE new_targets = 0").get()?.n, 1);
});

test("重复预留保留原日期，不重复扣减，事务回退撤消预留", (context) => {
  const database = fixture(context);
  const request = { user: "first", now: today, level: "N5" as const, sessionId: "same", count: 30 };
  database.exec("BEGIN IMMEDIATE");
  try {
    reserveFormalStudy(database, request);
    reserveFormalStudy(database, request);
    reserveFormalStudy(database, { ...request, now: tomorrow });
    assert.throws(() => reserveFormalStudy(database, { ...request, count: 31 }), /预留/u);
    assert.throws(() => reserveFormalStudy(database, { ...request, level: "N4" }), /预留/u);
    assert.equal(formalStudyRemaining(database, "first", today), 10);
    assert.equal(formalStudyRemaining(database, "first", tomorrow), 40);
  } finally {
    database.exec("ROLLBACK");
  }
  assert.equal(formalStudyRemaining(database, "first", today), 40);
});

test("旧版 N5 的已有计划计入保存当天，有预留记录的跨日计划不再扣减", (context) => {
  const database = fixture(context);
  saveFormalStudySession(database, "legacy", "N5", { id: "legacy-plan", day: "2026-12-04", cursor: 0, feedback: null, plan: JSON.stringify({
    steps: ["learn", "practice", "learn", "review", "learn"].map((kind) => ({ step: { kind } })),
  }) });
  assert.equal(formalStudyRemaining(database, "legacy", today), 37);
  assert.equal(formalStudyRemaining(database, "legacy", tomorrow), 40);

  const request = { user: "current", now: today, level: "N5" as const, sessionId: "tracked-plan", count: 2 };
  database.exec("BEGIN IMMEDIATE");
  try {
    reserveFormalStudy(database, request);
    const snapshot = { id: request.sessionId, day: "2026-12-04", cursor: 0, feedback: null, plan: JSON.stringify({
      steps: ["learn", "practice", "learn", "practice"].map((kind) => ({ step: { kind } })),
    }) };
    saveFormalStudySession(database, request.user, "N5", snapshot);
    saveFormalStudySession(database, request.user, "N5", { ...snapshot, day: "2026-12-05" });
    assert.equal(formalStudyRemaining(database, "current", today), 38);
    assert.equal(formalStudyRemaining(database, "current", tomorrow), 40);
  } finally {
    database.exec("ROLLBACK");
  }
});
