import assert from "node:assert/strict";
import { test } from "node:test";
import { GET, POST } from "../src/app/api/starter-concepts/route.ts";
import { POST as lessonAction } from "../src/app/api/starter/route.ts";
import type { StarterConceptResult, StarterConceptState, StarterStudyState } from "../src/domain/study.ts";
import { Accounts } from "../src/server/accounts.ts";
import { getDatabase } from "../src/server/database.ts";
import { appendLearnerMilestone } from "../src/server/learner-events.ts";

test("起步课概念按账号与例句接触开放，理解题只返回选项与本次结果", async (t) => {
  let requestTime = 0;
  t.mock.method(performance, "now", () => requestTime += 1000);
  process.env.CURVE_DB_PATH = ":memory:";
  process.env.CURVE_CONTENT_SCOPE = "trial";
  const database = getDatabase();
  const accounts = new Accounts(database);
  const register = (username: string) => accounts.register({
    username, password: "concept-review-test", inviteCode: accounts.createInvite(),
  });
  const learner = register("concept-learner");
  const other = register("concept-other");
  function request(token?: string, data?: object, path = "/api/starter-concepts", origin?: string) {
    const headers = new Headers();
    if (token) headers.set("cookie", `curve_session=${token}`);
    if (data) headers.set("content-type", "application/json");
    if (origin) headers.set("origin", origin);
    return new Request(`http://curve.test${path}`, {
      headers, method: data ? "POST" : "GET", body: data ? JSON.stringify(data) : undefined,
    });
  }
  const answer = { action: "answer", id: "c.助詞の読み", checkId: "q.c.助詞の読み.1", option: 0 };
  assert.equal((await GET(request())).status, 401);
  assert.equal((await POST(request(undefined, answer))).status, 401);
  assert.equal((await GET(request(learner.token))).status, 409);
  for (const { userId } of [learner, other]) accounts.saveProfile(userId, { goals: ["jlpt"], minutes: 10, domains: [] });
  assert.equal((await GET(request(learner.token))).status, 409);

  const occurredAt = new Date().toISOString();
  for (const { userId } of [learner, other]) {
    appendLearnerMilestone(database, { userId, kind: "exit_passed", targetId: "completed-exit-fixture", occurredAt });
  }
  const read = async (token: string) => {
    const response = await GET(request(token));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    return (await response.json()) as StarterConceptState;
  };
  assert.deepEqual(await read(learner.token), { concepts: [] });
  assert.equal((await POST(request(learner.token, answer))).status, 409);
  const started = await lessonAction(request(learner.token, { action: "start" }, "/api/starter"));
  assert.equal(started.status, 200);
  const state = (await started.json()) as StarterStudyState;
  assert.ok(state.lesson?.step.kind === "listen");
  assert.deepEqual(await read(learner.token), { concepts: [] });
  const exposed = await lessonAction(request(learner.token, {
    action: "advance", lessonId: state.lesson.id, version: state.lesson.version,
  }, "/api/starter"));
  assert.equal(exposed.status, 200);

  const { concepts } = await read(learner.token);
  assert.deepEqual(concepts.map(({ id }) => id), [answer.id]);
  const [card] = concepts;
  assert.equal(card.state, "unread");
  assert.deepEqual(card.lessonIds, ["starter.01"]);
  assert.ok(card.examples.length > 0);
  assert.ok(card.check);
  assert.equal(card.check.id, answer.checkId);
  assert.deepEqual(Object.keys(card.check).sort(), ["id", "options", "prompt"]);
  assert.equal((await POST(request(other.token, answer))).status, 409);
  assert.deepEqual(await read(other.token), { concepts: [] });
  assert.equal((await POST(request(learner.token, { action: "complete", id: answer.id }))).status, 409);
  for (const body of [
    { ...answer, option: -1 }, { ...answer, option: 0.5 }, { ...answer, option: "0" },
    { ...answer, id: "" }, { ...answer, checkId: "x".repeat(129) }, { ...answer, answer: 0 },
  ]) assert.equal((await POST(request(learner.token, body))).status, 400);
  assert.equal((await POST(request(learner.token, answer, "/api/starter-concepts", "https://elsewhere.test"))).status, 403);
  assert.equal((await POST(request(learner.token, { ...answer, checkId: "outdated-question" }))).status, 409);

  const wrong = await POST(request(learner.token, { ...answer, option: 1 }));
  assert.equal(wrong.status, 200);
  const tried = (await wrong.json()) as StarterConceptResult;
  assert.equal(tried.correct, false);
  assert.equal(tried.state.concepts[0].state, "unread");
  const correct = await POST(request(learner.token, answer));
  assert.equal(correct.status, 200);
  const completed = (await correct.json()) as StarterConceptResult;
  assert.equal(completed.correct, true);
  assert.equal(completed.state.concepts[0].state, "read");
  assert.deepEqual(await read(learner.token), completed.state);
  assert.deepEqual(await read(other.token), { concepts: [] });

  process.env.CURVE_CONTENT_SCOPE = "published";
  assert.equal((await GET(request(learner.token))).status, 404);
  assert.equal((await POST(request(learner.token, answer))).status, 404);
});
