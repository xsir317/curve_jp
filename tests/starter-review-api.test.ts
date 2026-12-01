import assert from "node:assert/strict";
import { test } from "node:test";
import { GET as progress } from "../src/app/api/progress/route.ts";
import { GET as audio, HEAD as audioHead } from "../src/app/api/starter-review/audio/[question]/route.ts";
import { GET, POST } from "../src/app/api/starter-review/route.ts";
import type { StarterReviewResult, StarterReviewState } from "../src/domain/study.ts";
import { Accounts } from "../src/server/accounts.ts";
import { getDatabase } from "../src/server/database.ts";
import { appendLearnerMilestone } from "../src/server/learner-events.ts";

test("起步词汇复习按试用范围、阶段和账户开放，听辨只提供本题的私有音频", async () => {
  process.env.CURVE_DB_PATH = ":memory:";
  process.env.CURVE_CONTENT_SCOPE = "trial";
  const database = getDatabase();
  const accounts = new Accounts(database);
  const register = (username: string) => accounts.register({
    username, password: "starter-review-test", inviteCode: accounts.createInvite(),
  });
  const learner = register("review-learner");
  const other = register("review-other");
  const request = (token?: string, path = "/api/starter-review", data?: object, method = data ? "POST" : "GET") => {
    const headers = new Headers({ Range: "bytes=0-31" });
    if (token) headers.set("cookie", `curve_session=${token}`);
    if (data) headers.set("content-type", "application/json");
    return new Request(`http://curve.test${path}`, { headers, method, body: data ? JSON.stringify(data) : undefined });
  };
  assert.equal((await GET(request())).status, 401);
  assert.equal((await GET(request(learner.token))).status, 409);
  for (const session of [learner, other]) {
    accounts.saveProfile(session.userId, { goals: ["jlpt"], minutes: 10, domains: [] });
  }
  assert.equal((await POST(request(learner.token, undefined, { action: "start" }))).status, 409);
  const occurredAt = new Date().toISOString();
  for (const { userId } of [learner, other]) {
    appendLearnerMilestone(database, { userId, kind: "exit_passed", targetId: "completed-exit-fixture", occurredAt });
  }
  const locked = await GET(request(learner.token));
  assert.equal(locked.status, 200);
  assert.deepEqual(await locked.json(), { due: 0, nextDue: null, session: null });
  appendLearnerMilestone(database, { userId: learner.userId, kind: "starter_completed", targetId: "starter.01", occurredAt });
  process.env.CURVE_CONTENT_SCOPE = "published";
  assert.equal((await GET(request(learner.token))).status, 404);
  process.env.CURVE_CONTENT_SCOPE = "trial";
  const start = await POST(request(learner.token, undefined, { action: "start" }));
  assert.equal(start.status, 200);
  const result: StarterReviewResult = await start.json();
  const { question } = result.state.session ?? {};
  assert.ok(question?.kind === "listen");
  assert.equal(result.feedback, null);
  assert.deepEqual(Object.keys(question).sort(), ["audio", "id", "kind", "options"]);
  assert.deepEqual(await (await GET(request(learner.token))).json(), result.state);
  const audioContext = { params: Promise.resolve({ question: question.id }) };
  assert.equal((await audio(request(other.token, question.audio), audioContext)).status, 404);
  const range = await audio(request(learner.token, question.audio), audioContext);
  assert.equal(range.status, 206);
  assert.equal(range.headers.get("cache-control"), "private, no-store");
  assert.equal(range.headers.get("content-type"), "audio/mpeg");
  assert.equal((await range.arrayBuffer()).byteLength, 32);
  const head = await audioHead(request(learner.token, question.audio, undefined, "HEAD"), audioContext);
  assert.equal(head.status, 206);
  assert.equal((await head.arrayBuffer()).byteLength, 0);
  const option = question.options[0].id;
  const reply = { action: "answer", questionId: question.id, answer: option, responseMs: 1600 };
  assert.equal((await POST(request(other.token, undefined, reply))).status, 409);
  const graded = await POST(request(learner.token, undefined, reply));
  assert.equal(graded.status, 200);
  const gradedResult: StarterReviewResult = await graded.json();
  assert.ok(gradedResult.feedback?.nextDue);
  assert.equal((await audio(request(learner.token, question.audio), audioContext)).status, 404);
  const resumed: StarterReviewState = await (await GET(request(learner.token))).json();
  assert.equal(resumed.session?.position, 2);
  const overview = await progress(request(learner.token, "/api/progress"));
  assert.equal((await overview.json()).n5.nextDue, gradedResult.feedback.nextDue);
});
