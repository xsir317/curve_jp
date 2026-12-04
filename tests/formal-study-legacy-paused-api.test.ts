import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { courseStudyHandlers } from "../src/app/api/v1/course-study-handlers.ts";
import type { FormalStudyQuestion } from "../src/domain/formal-study.ts";
import type { N4StudyState } from "../src/domain/n4-study-session.ts";
import { Accounts } from "../src/server/accounts.ts";
import { getDatabase } from "../src/server/database.ts";
import { CourseStudyService } from "../src/server/formal-lesson-study.ts";
import { FormalStudySchedule } from "../src/server/formal-study-schedule.ts";
import { readFormalStudySession, saveFormalStudySession } from "../src/server/formal-study-store.ts";

test("旧 N4 接口能复习暂停课程的同级题，续做共用会话且保留课程断点", async () => {
  process.env.CURVE_DB_PATH = ":memory:";
  const database = getDatabase();
  const accounts = new Accounts(database);
  const learner = accounts.register({ username: "paused-api", password: "test-password", inviteCode: accounts.createInvite() });
  accounts.saveProfile(learner.userId, { goals: ["jlpt"], minutes: 1, domains: [], startingLevel: "N4" });
  let now = new Date("2026-12-06T04:00:00Z");
  const grade = new CourseStudyService(database, "N4", undefined, { clock: () => now });
  const shared = new CourseStudyService(database, "review", undefined, { clock: () => now });
  const questions: FormalStudyQuestion[] = (["N4", "N3"] as const).map((level) => ({ id: `${level}-question`, level,
    cardId: `${level}-card`, item: `${level}-item`, dimension: "读音", contentVersion: `${level}-r1`, kind: "reading",
    prompt: "写出假名。", accepted: ["かくにん"], feedback: "確認", answerMode: "kana", estimatedSeconds: 30 }));
  const schedule = new FormalStudySchedule(database, () => questions.map((question) => ({ question, introduced: true })));
  grade.useSchedule(schedule);
  shared.useSchedule(schedule);
  const snapshot = { id: randomUUID(), day: "2026-12-05", cursor: 0, feedback: null, plan: JSON.stringify({
    version: "N4-r1", mode: "lesson", lessonId: "paused-lesson", title: "待续课次", dailyStop: 0,
    steps: [{ id: randomUUID(), kind: "card", card: { id: "unseen-card", kind: "vocabulary", title: "未学内容", examples: [] } }],
  }) };
  saveFormalStudySession(database, learner.userId, "N4", snapshot);
  const legacy = courseStudyHandlers("N4", () => grade, undefined, () => shared);
  const payload = (action?: object) => new Request("https://curve.test/api/v1/n4-study", {
    method: action ? "POST" : "GET", headers: { cookie: `curve_session=${learner.token}`, "content-type": "application/json" },
    ...(action && { body: JSON.stringify(action) }),
  });
  const state = async (response: Response) => {
    assert.equal(response.status, 200, await response.clone().text());
    return await response.json() as N4StudyState;
  };
  assert.equal((await state(await legacy.GET(payload()))).due, 1);
  const review = (await state(await legacy.POST(payload({ action: "review" })))).session;
  assert.ok(review?.step.kind === "question");
  assert.equal(review.step.question.level, "N4");
  assert.equal(review.total, 1);
  assert.deepEqual((await state(await legacy.GET(payload()))).session, review);
  const mixedHandler = courseStudyHandlers("review", () => shared);
  assert.deepEqual((await state(await mixedHandler.GET(payload()))).session, review);
  const step = { sessionId: review.id, stepId: review.step.id };
  const answered = await state(await legacy.POST(payload({ action: "answer", ...step, attemptId: randomUUID(), answer: "ちがう", elapsedMs: 100 })));
  assert.ok(answered.session?.step.kind === "question" && answered.session.step.feedback?.correct === false);
  const revealed = await state(await legacy.POST(payload({ action: "reveal", ...step })));
  assert.ok(revealed.session?.step.kind === "question" && revealed.session.step.feedback?.accepted);
  assert.equal((await state(await legacy.POST(payload({ action: "next", ...step })))).session, undefined);
  assert.deepEqual({ ...readFormalStudySession(database, learner.userId, "N4") }, snapshot);

  now = new Date("2026-12-07T04:00:00Z");
  const mixed = shared.review(learner.userId).session;
  assert.equal(mixed?.total, 2);
  assert.equal((await state(await legacy.GET(payload()))).session, undefined);
  assert.equal((await legacy.POST(payload({ action: "answer", sessionId: mixed?.id, stepId: mixed?.step.id,
    attemptId: randomUUID(), answer: "かくにん", elapsedMs: 100 }))).status, 409);
});
