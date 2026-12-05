import assert from "node:assert/strict";
import { test } from "node:test";
import r1 from "../content-archive/n3/manifest-r1.json" with { type: "json" };
import type { FormalStudyLevel, FormalStudyQuestion } from "../src/domain/formal-study.ts";
import { Accounts } from "../src/server/accounts.ts";
import { openDatabase } from "../src/server/database.ts";
import { FormalStudySchedule } from "../src/server/formal-study-schedule.ts";
import { appendStudyAttempt, readLearnerEvents, readLearnerEvidence } from "../src/server/learner-events.ts";
import { studyDay } from "../src/server/learning-activity.ts";

function question(level: FormalStudyLevel, item: string, seconds: number,
  dimension: FormalStudyQuestion["dimension"] = "读音"): FormalStudyQuestion {
  return { id: `${level}-${item}`, cardId: item, item, dimension, level, kind: "reading", contentVersion: `${level}-r1`,
    prompt: "確認の読み方は？", accepted: ["かくにん"], feedback: "確認", answerMode: "kana", estimatedSeconds: seconds };
}

test("各级复习和新学从同一每日计划取题，共享要求去重且超额题仍到期", () => {
  using database = openDatabase(":memory:");
  const accounts = new Accounts(database);
  const user = accounts.register({ inviteCode: accounts.createInvite(), username: "shared-test", password: "test-password" }).userId;
  database.prepare("INSERT INTO account_profiles (user_id,goals,minutes,domains) VALUES (?,?,?,?)").run(user, "[]", 10, "[]");
  const n5 = question("N5", "shared", 120);
  const n4 = question("N4", "shared", 150);
  const n4Advanced = question("N4", "req.shared.formal-reading", 150);
  const n3 = Array.from({ length: 3 }, (_, i) => question("N3", `other-${i}`, 150));
  const scheduler = () => new FormalStudySchedule(database, () => [n5, n4, n4Advanced, ...n3]
    .map((question) => ({ question, introduced: true })));
  const now = new Date("2026-12-05T07:00:00Z");
  assert.deepEqual(scheduler().preview(user, now), { due: 5, available: 4, newSeconds: 30 });
  assert.deepEqual(scheduler().takeReview(user, now, "N5").map(({ item }) => item), ["shared"]);
  assert.deepEqual(scheduler().takeReview(user, now, "N4").map(({ item }) => item), ["req.shared.formal-reading"]);
  assert.deepEqual(scheduler().takeReview(user, now).map(({ item }) => item), ["other-0", "other-1"]);
  assert.deepEqual(scheduler().takeReview(user, now), []);
  assert.deepEqual(scheduler().preview(user, now), { due: 1, available: 0, newSeconds: 30, extraAvailable: true });
  scheduler().reserveNew(user, now, 30);
  assert.equal(scheduler().preview(user, now).newSeconds, 0);
  assert.equal(scheduler().preview(user, new Date("2026-12-06T07:00:00Z")).available, 4);
});

test("显式加练使用同一候选和去重记录，每天最多安排一组五分钟", () => {
  using database = openDatabase(":memory:");
  const accounts = new Accounts(database);
  const user = accounts.register({ inviteCode: accounts.createInvite(), username: "extra-test", password: "test-password" }).userId;
  database.prepare("INSERT INTO account_profiles (user_id,goals,minutes,domains) VALUES (?,?,?,?)").run(user, "[]", 10, "[]");
  const schedule = new FormalStudySchedule(database, () => Array.from({ length: 12 }, (_, index) =>
    ({ question: question("N3", `w.${index}`, 120), introduced: true })));
  const now = new Date("2026-12-05T07:00:00Z");
  assert.deepEqual(schedule.takeExtraReview(user, now), []);
  assert.equal(schedule.takeReview(user, now).length, 5);
  assert.equal(schedule.preview(user, now).extraAvailable, true);
  assert.equal(schedule.takeExtraReview(user, now).length, 2);
  assert.deepEqual(schedule.takeExtraReview(user, now), []);
  assert.deepEqual(schedule.preview(user, now), { due: 5, available: 0, newSeconds: 0 });
});

test("正式知义证据沿用通用事件和到期规则", async (context) => {
  using database = openDatabase(":memory:");
  const user = "meaning-evidence";
  const now = new Date("2026-12-05T07:00:00Z");
  const item = "w.n3.c18796bfd9";
  const questionId = "n3-c18796bfd9-01";
  const evidence = { user, ts: now.toISOString(), item, dim: "知义", outcome: "pass", evidence: "strong", modality: "typed",
    context: `n3-study:${questionId}` } as const;
  appendStudyAttempt(database, "n3-study", {
    userId: user, attemptId: "period-answer", day: studyDay(now), sessionId: "historical-session",
    contentVersion: r1.version, reviewDue: false, submission: { kind: "choice", value: "有起止范围的一段时间" }, evidence,
  });

  await context.test("通用入口保留带课程来源的证据和原始事件", () => {
    assert.deepEqual(readLearnerEvidence(database, user), [evidence]);
    assert.deepEqual(readLearnerEvidence(database, user, item), [evidence]);
    const [record] = readLearnerEvents(database, user);
    assert.ok(record.kind === "attempt");
    assert.equal(record.contentVersion, r1.version);
    assert.equal(record.submission?.value, "有起止范围的一段时间");
  });

  await context.test("排程使用同一证据决定何时复习当前题", () => {
    const current: FormalStudyQuestion = {
      ...question("N3", item, 30, "知义"), id: questionId, contentVersion: "current-version",
      kind: "choice", prompt: "もうしこみの【きかん】はらいげつからです。\n【きかん】是什么意思？",
      accepted: ["有起止范围的一段时间"], answerMode: "exact",
    };
    const schedule = new FormalStudySchedule(database, () => [{ question: current, introduced: true }]);
    assert.equal(schedule.preview(user, now, "N3").due, 0);
    assert.deepEqual(schedule.takeReview(user, new Date("2026-12-06T07:00:00Z"), "N3").map(({ id }) => id), [questionId]);
  });
});
