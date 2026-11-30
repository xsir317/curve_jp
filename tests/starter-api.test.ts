import assert from "node:assert/strict";
import { test } from "node:test";
import { GET as readActivity } from "../src/app/api/progress/route.ts";
import { GET, POST } from "../src/app/api/starter/route.ts";
import { Accounts } from "../src/server/accounts.ts";
import { getDatabase } from "../src/server/database.ts";
import type { StarterStudyState } from "../src/server/starter-study.ts";

test("起步期要求完成引导和出口测试，实作题计入本人的学习活动", async () => {
  process.env.CURVE_DB_PATH = ":memory:";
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

  database.prepare(`
    INSERT INTO learning_sessions (id, user_id, day, mode, steps_json, cursor, step_count, exit_passed)
    VALUES ('completed-exit-fixture', ?, '2026-12-01', 'exit', '[]', 20, 20, 1)
  `).run(session.userId);
  const started = await POST(request(session.token, { action: "start" }));
  assert.equal(started.status, 200);
  let current = await started.json() as StarterStudyState;
  assert.equal(current.eligible, true);
  assert.equal(current.lesson?.id, "starter.01");
  for (const action of ["advance", "advance", "answer"] as const) {
    assert.ok(current.lesson);
    const response = await POST(request(session.token, {
      action, lessonId: current.lesson.id, version: current.lesson.version,
      ...(action === "answer" ? { answer: "わかりません" } : {}),
    }));
    assert.equal(response.status, 200);
    current = await response.json() as StarterStudyState;
  }
  assert.equal((await activity(session.token)).answers, 1);
  assert.equal((await activity(session.token)).newItems, 0);
  assert.equal((await activity(other.token)).answers, 0);
  assert.equal((await GET(request(other.token))).status, 200);
  assert.equal((await (await GET(request(other.token))).json()).lesson, null);
});
