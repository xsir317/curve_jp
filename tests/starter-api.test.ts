import assert from "node:assert/strict";
import { test } from "node:test";
import { GET as readActivity } from "../src/app/api/progress/route.ts";
import { GET, POST } from "../src/app/api/starter/route.ts";
import { GET as readKana } from "../src/app/api/v1/study/route.ts";
import type { LearningOverviewResult, StarterStudyState } from "../src/domain/study.ts";
import { Accounts } from "../src/server/accounts.ts";
import { getDatabase } from "../src/server/database.ts";
import { appendLearnerMilestone } from "../src/server/learner-events.ts";

test("起步期要求完成引导和出口测试，实作题计入本人的学习活动", async (t) => {
  let requestTime = 0;
  t.mock.method(performance, "now", () => requestTime += 1000);
  process.env.CURVE_DB_PATH = ":memory:";
  process.env.CURVE_CONTENT_SCOPE = "trial";
  const database = getDatabase();
  const accounts = new Accounts(database);
  const session = accounts.register({
    username: "starter-learner", password: "starter-test-password",
    inviteCode: accounts.createInvite(),
  });
  const other = accounts.register({
    username: "another-learner", password: "another-test-password",
    inviteCode: accounts.createInvite(),
  });
  const profile = { goals: ["jlpt"], minutes: 10, domains: [] };
  function request(token?: string, data?: object, path = "/api/starter") {
    const headers = new Headers();
    if (token) headers.set("cookie", `curve_session=${token}`);
    if (data) headers.set("content-type", "application/json");
    return new Request(`http://curve.test${path}`, {
      headers, method: data ? "POST" : "GET", body: data ? JSON.stringify(data) : undefined,
    });
  }
  const activity = async (token: string) => {
    const response = await readActivity(request(token, undefined, "/api/progress?view=today"));
    assert.equal(response.status, 200);
    return (await response.json()).today;
  };
  const phases = async (token: string) => {
    const response = await readActivity(request(token, undefined, "/api/progress"));
    assert.equal(response.status, 200);
    return ((await response.json()) as LearningOverviewResult).phases;
  };
  const starterReviewEnabled = async (token: string) => {
    const response = await readKana(request(token, undefined, "/api/v1/study"));
    assert.equal(response.status, 200);
    return (await response.json()).starterReviewEnabled;
  };

  assert.equal((await GET(request())).status, 401);
  assert.equal((await GET(request(session.token))).status, 409);
  accounts.saveProfile(session.userId, profile);
  accounts.saveProfile(other.userId, profile);
  const locked = await GET(request(session.token));
  assert.equal(locked.status, 200);
  assert.equal(locked.headers.get("cache-control"), "no-store");
  assert.equal((await locked.json()).eligible, false);
  assert.equal((await POST(request(session.token, { action: "start" }))).status, 409);
  assert.equal((await activity(session.token)).answers, 0);
  assert.deepEqual(await phases(session.token), {
    kana: { total: 71, recognitionVerified: 0, listeningVerified: 0, levelReady: false, exitPassed: false, kanaGraduated: false },
    starter: { eligible: false, completed: 0, total: 3 },
  });

  appendLearnerMilestone(database, {
    userId: session.userId, kind: "exit_passed", targetId: "completed-exit-fixture", occurredAt: new Date().toISOString(),
  });
  assert.equal((await phases(session.token)).kana.kanaGraduated, true);
  assert.equal(await starterReviewEnabled(session.token), false);
  const started = await POST(request(session.token, { action: "start" }));
  assert.equal(started.status, 200);
  let current = await started.json() as StarterStudyState;
  assert.equal(current.eligible, true);
  assert.equal((await phases(session.token)).kana.kanaGraduated, true);
  assert.equal(await starterReviewEnabled(session.token), false);
  assert.equal((await phases(other.token)).kana.kanaGraduated, false);
  assert.equal(current.lesson?.id, "starter.01");
  for (let step = 0; step < 2; step++) {
    assert.ok(current.lesson);
    const response = await POST(request(session.token, {
      action: "advance", lessonId: current.lesson.id, version: current.lesson.version,
    }));
    assert.equal(response.status, 200);
    current = await response.json() as StarterStudyState;
  }
  assert.deepEqual(current.lesson?.step, { kind: "word", prompt: "那个", incorrect: false });
  const submit = async (action: object) => {
    assert.ok(current.lesson);
    const next = await POST(request(session.token, {
      ...action, lessonId: current.lesson.id, version: current.lesson.version,
    }));
    assert.equal(next.status, 200);
    return await next.json() as StarterStudyState;
  };
  for (const reading of ["sore", "これ", "mizu", "おちゃ"]) {
    assert.equal(current.lesson?.step.kind, "word");
    current = await submit({ action: "answer", answer: reading, responseMs: 800 });
    assert.equal(current.lesson?.step.kind, "word-result");
    current = await submit({ action: "advance" });
  }
  assert.ok(current.lesson);
  assert.equal(current.lesson.step.kind, "dictation");
  const answer = { action: "answer", lessonId: current.lesson.id, version: current.lesson.version, answer: "わかりません" };
  for (const responseMs of [-1, 1.5, 86_400_001, "1000"]) {
    assert.equal((await POST(request(session.token, { ...answer, responseMs }))).status, 400);
  }
  assert.equal((await activity(session.token)).answers, 4);
  const response = await POST(request(session.token, { ...answer, responseMs: 86_400_000 }));
  assert.equal(response.status, 200);
  const row = database.prepare("SELECT response_ms, submitted_at FROM starter_study_answers WHERE user_id = ?").get(session.userId);
  assert.ok(row);
  assert.equal(row.response_ms, 86_400_000);
  assert.ok(typeof row.submitted_at === "string" && Number.isFinite(Date.parse(row.submitted_at)));
  assert.equal((await activity(session.token)).answers, 5);
  assert.equal((await activity(session.token)).newItems, 4);
  assert.equal((await activity(other.token)).answers, 0);
  assert.equal((await GET(request(other.token))).status, 200);
  assert.equal((await (await GET(request(other.token))).json()).lesson, null);

  current = await response.json() as StarterStudyState;
  for (const action of [
    { action: "answer", answer: "それはみずですか" },
    { action: "advance" },
    { action: "answer", answer: "それはおちゃですか" },
    { action: "advance" },
  ]) {
    assert.ok(current.lesson);
    const next = await POST(request(session.token, {
      ...action, lessonId: current.lesson.id, version: current.lesson.version,
    }));
    assert.equal(next.status, 200);
    current = await next.json() as StarterStudyState;
  }
  const phaseProgress = await phases(session.token);
  assert.equal(phaseProgress.kana.exitPassed, true);
  assert.deepEqual(phaseProgress.starter, { eligible: true, completed: 1, total: 3 });
  assert.deepEqual((await phases(other.token)).starter, { eligible: false, completed: 0, total: 3 });
  assert.equal(await starterReviewEnabled(session.token), true);
  assert.equal(await starterReviewEnabled(other.token), false);

  appendLearnerMilestone(database, {
    userId: session.userId, kind: "starter_completed", targetId: "starter.02", occurredAt: new Date().toISOString(),
  });
  const third = await (await POST(request(session.token, { action: "start" }))).json() as StarterStudyState;
  assert.equal(third.lesson?.id, "starter.03");
  current = third;
  current = await submit({ action: "advance" });
  const beforeHelp = await activity(session.token);
  const lookup = { action: "lookup", lessonId: current.lesson?.id, version: current.lesson?.version, itemId: "w.水.1" };
  assert.equal((await POST(request(undefined, lookup))).status, 401);
  assert.equal((await POST(request(other.token, lookup))).status, 409);
  assert.equal((await POST(request(session.token, { ...lookup, version: -1 }))).status, 400);
  current = await submit({ action: "lookup", itemId: "w.水.1" });
  assert.ok(current.lesson?.step.kind === "read");
  assert.ok(current.lesson.step.dialogue[1]?.lookups?.some(({ details }) => details?.reading === "みず"));
  assert.deepEqual(await (await GET(request(session.token))).json(), current);
  assert.deepEqual(await activity(session.token), beforeHelp);
});
