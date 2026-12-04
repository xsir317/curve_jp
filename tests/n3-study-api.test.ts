import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { GET as getToday } from "../src/app/api/v1/study/route.ts";
import { createReviewedContentBatch, importReviewedContentBatch, reviewedContentDigest } from "../src/content/reviewed-content-db.ts";
import type { N4StudyState } from "../src/domain/n4-study-session.ts";
import { Accounts } from "../src/server/accounts.ts";
import { getDatabase } from "../src/server/database.ts";
import { readLearnerEvents } from "../src/server/learner-events.ts";

test("开发 N3 从 SQLite 读纯文字课程，验证入口、账号隔离、作答和续学", async (context) => {
  const { GET, POST } = await import("../src/app/api/v1/n3-study/route.ts");
  const folder = mkdtempSync(join(tmpdir(), "curve-n3-api-"));
  context.after(() => rmSync(folder, { recursive: true, force: true }));
  Object.assign(process.env, { NODE_ENV: "test" });
  process.env.CURVE_DB_PATH = ":memory:";
  process.env.CURVE_CONTENT_SCOPE = "trial";
  delete process.env.CURVE_N3_CONTENT_DB;

  const learners = getDatabase();
  const accounts = new Accounts(learners);
  const createLearner = (username: string) => accounts.register({
    username, password: "local-test-password", inviteCode: accounts.createInvite(),
  });
  const learner = createLearner("n3-learner");
  const other = createLearner("other-learner");
  const profile = { goals: ["jlpt"], domains: [], minutes: 10 };
  const endpoint = "http://curve.test/api/v1/n3-study";
  const cookie = (token: string) => ({ cookie: `curve_session=${token}` });
  const get = (token = learner.token) => GET(new Request(endpoint, { headers: cookie(token) }));
  const post = (action: object, token = learner.token) => POST(new Request(endpoint, {
    method: "POST", headers: { ...cookie(token), origin: "http://curve.test", "content-type": "application/json" },
    body: JSON.stringify(action),
  }));
  const todayEnabled = async (token = learner.token) => (await (await getToday(new Request("http://curve.test/api/v1/study", {
    headers: cookie(token),
  }))).json()).n3StudyEnabled === true;
  const state = async (response: Response): Promise<N4StudyState> => {
    assert.equal(response.status, 200);
    return response.json();
  };

  assert.equal((await GET(new Request(endpoint))).status, 401);
  assert.equal((await get()).status, 409);
  accounts.saveProfile(learner.userId, profile);
  accounts.saveProfile(other.userId, profile);
  assert.equal((await get(other.token)).status, 404);
  assert.equal(await todayEnabled(other.token), false);

  const point = "w.n3.大家.1";
  const card = {
    id: "n3.v.大家", kind: "vocabulary", title: "大家", reading: "おおや",
    explanation: "房东", pointIds: [point], examples: [], zhTrap: "「大家さん」是房东。",
  };
  const question = {
    id: "n3.q.大家", cardId: card.id, kind: "choice", prompt: "大家さんから連絡がありました。\n「大家さん」指谁？",
    options: ["房东", "邻居"], accepted: ["房东"], feedback: "这里的「大家さん」是房东。",
    item: point, dimension: "知义",
  };
  const course = { version: "fixture", modules: [{ id: "N3-M01", title: "模块", lessons: [
    { id: "n3-m01-l01", title: "文字课", cards: [card], questions: [question] },
  ] }] };
  const payload = { review: { status: "draft" }, content: course };
  const path = join(folder, "n3-content.sqlite");
  const content = new DatabaseSync(path);
  try {
    importReviewedContentBatch(content, createReviewedContentBatch("n3-text-course", [], [
      { kind: "course", id: "n3", version: reviewedContentDigest(payload), payload },
    ]));
  } finally {
    content.close();
  }
  process.env.CURVE_N3_CONTENT_DB = path;
  Object.assign(process.env, { NODE_ENV: "production" });
  assert.equal((await get(other.token)).status, 404);
  assert.equal(await todayEnabled(other.token), false);
  Object.assign(process.env, { NODE_ENV: "test" });
  assert.equal(await todayEnabled(), true);
  assert.equal((await state(await get())).phase, "ready");

  const started = await state(await post({ action: "start", lessonId: "n3-m01-l01" }));
  assert.equal(started.session?.step.kind, "card");
  assert.ok(started.session?.step.kind === "card");
  assert.deepEqual(started.session.step.card.examples, []);
  assert.equal(started.session.step.card.zhTrap, "「大家さん」是房东。");
  assert.equal(started.session.step.card.audio, undefined);
  const sessionId = started.session.id;
  const cardStep = started.session.step.id;
  assert.equal((await post({ action: "next", sessionId, stepId: cardStep }, other.token)).status, 409);

  const exercise = await state(await post({ action: "next", sessionId, stepId: cardStep }));
  assert.ok(exercise.session?.step.kind === "question");
  assert.equal(exercise.session.step.question.prompt, question.prompt);
  assert.equal(exercise.session.step.question.audio, undefined);
  assert.doesNotMatch(JSON.stringify(exercise.session.step.question), /"accepted"/u);
  assert.deepEqual((await state(await get())).session, exercise.session);

  const stepId = exercise.session.step.id;
  const answer = { action: "answer", sessionId, stepId, attemptId: randomUUID(), answer: "房东", elapsedMs: 580 };
  const feedback = await state(await post(answer));
  assert.ok(feedback.session?.step.kind === "question" && feedback.session.step.feedback?.correct);
  assert.deepEqual(await state(await post(answer)), feedback);
  const complete = await state(await post({ action: "next", sessionId, stepId }));
  assert.equal(complete.phase, "done");
  assert.equal(complete.modules[0].lessons[0].status, "done");
  assert.equal((await state(await get(other.token))).phase, "ready");
  const events = readLearnerEvents(learners, learner.userId).filter(({ source }) => source === "n3-study");
  assert.deepEqual(events.map(({ kind }) => kind), ["study_card_encountered", "attempt", "study_lesson_completed"]);
  assert.equal(events.find((event) => event.kind === "attempt")?.correct, true);
  assert.deepEqual(events.flatMap((event) => event.kind === "study_card_encountered" || event.kind === "study_lesson_completed"
    ? [[event.targetId, event.lessonId, event.level]] : []), [[question.cardId, "n3-m01-l01", "N3"], ["n3-m01-l01", "n3-m01-l01", "N3"]]);
});
