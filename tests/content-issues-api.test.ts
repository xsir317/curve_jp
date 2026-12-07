import assert from "node:assert/strict";
import { test } from "node:test";
import { POST as report } from "../src/app/api/content-issues/route.ts";
import { GET as starterState, POST as starter } from "../src/app/api/starter/route.ts";
import { Accounts } from "../src/server/accounts.ts";
import { getDatabase } from "../src/server/database.ts";
import { appendLearnerMilestone } from "../src/server/learner-events.ts";

test("起步期报错限定为本人当前步骤，保存服务端内容标识并去重", async (t) => {
  let requestTime = 0;
  t.mock.method(performance, "now", () => requestTime += 1000);
  process.env.CURVE_DB_PATH = ":memory:";
  process.env.CURVE_CONTENT_SCOPE = "trial";
  const database = getDatabase();
  const accounts = new Accounts(database);
  const session = accounts.register({
    username: "reporter",
    password: "report-test-password",
    inviteCode: accounts.createInvite(),
  });
  const another = accounts.register({
    username: "another-reporter",
    password: "another-report-password",
    inviteCode: accounts.createInvite(),
  });
  const profile = { goals: ["jlpt"], minutes: 10, domains: [] };

  function request(path: string, data: object, token?: string, origin?: string) {
    const headers = new Headers({ "content-type": "application/json" });
    if (token) headers.set("cookie", `curve_session=${token}`);
    if (origin) headers.set("origin", origin);
    return new Request(`http://curve.test/api/${path}`, {
      method: "POST", headers, body: JSON.stringify(data),
    });
  }

  const issue = { lessonId: "starter.01", version: 0, kind: "audio" };
  assert.equal((await report(request("content-issues", issue))).status, 401);
  assert.equal((await report(request("content-issues", issue, session.token))).status, 409);
  accounts.saveProfile(session.userId, profile);
  accounts.saveProfile(another.userId, profile);

  const previousScope = process.env.CURVE_CONTENT_SCOPE;
  process.env.CURVE_CONTENT_SCOPE = "published";
  try {
    const starterStatus = (token?: string) => starterState(new Request("http://curve.test/api/starter", {
      headers: token ? { cookie: `curve_session=${token}` } : {},
    }));
    assert.equal((await starterStatus()).status, 401);
    assert.equal((await report(request("content-issues", issue))).status, 401);
    assert.equal((await starterStatus(session.token)).status, 404);
    assert.equal((await starter(request("starter", { action: "start" }, session.token))).status, 404);
    assert.equal((await report(request("content-issues", issue, session.token))).status, 404);
    assert.deepEqual({ ...database.prepare(`
      SELECT (SELECT count(*) FROM learning_sessions) AS sessions,
        (SELECT count(*) FROM starter_study_progress) AS progress,
        (SELECT count(*) FROM starter_study_answers) AS answers,
        (SELECT count(*) FROM content_issue_reports) AS reports
    `).get() }, { sessions: 0, progress: 0, answers: 0, reports: 0 });
  } finally {
    if (previousScope === undefined) delete process.env.CURVE_CONTENT_SCOPE;
    else process.env.CURVE_CONTENT_SCOPE = previousScope;
  }

  assert.equal((await report(request("content-issues", issue, session.token))).status, 409);

  for (const userId of [session.userId, another.userId]) {
    appendLearnerMilestone(database, {
      userId, kind: "exit_passed", targetId: "exit-fixture", occurredAt: new Date().toISOString(),
    });
  }
  assert.equal((await report(request("content-issues", issue, session.token))).status, 409);
  assert.equal((await starter(request("starter", { action: "start" }, session.token))).status, 200);
  assert.equal((await report(request("content-issues", issue, another.token))).status, 409);
  assert.equal((await report(request("content-issues", issue, session.token, "https://elsewhere.test"))).status, 403);

  for (const data of [
    { ...issue, note: "あ".repeat(201) },
    { ...issue, kind: "unknown" },
    { ...issue, version: -1 },
    { ...issue, relatedIds: ["outside-the-lesson"] },
  ]) {
    assert.equal((await report(request("content-issues", data, session.token))).status, 400);
  }

  const timestampBeforeReport = Date.now();
  const recorded = await report(request("content-issues", { ...issue, note: " 第一句尾音较轻。 " }, session.token));
  assert.equal(recorded.status, 201);
  const contextRow = database.prepare("SELECT context_json FROM content_issue_reports WHERE id = 1").get();
  const savedContext = JSON.parse(String(contextRow?.context_json));
  assert.equal(savedContext.step.kind, "listen");
  assert.match(savedContext.contentVersion, /^[a-f0-9]{64}$/u);
  assert.equal(savedContext.input, undefined);
  assert.equal(recorded.headers.get("cache-control"), "no-store");
  assert.deepEqual(await recorded.json(), { saved: true });
  const duplicate = await report(request("content-issues", { ...issue, note: "不覆盖原备注" }, session.token));
  assert.equal(duplicate.status, 200);
  assert.deepEqual(await duplicate.json(), { saved: true });

  const advance = () => starter(request("starter", { action: "advance", lessonId: "starter.01", version: 0 }, session.token));
  assert.equal((await advance()).status, 200);
  assert.equal((await report(request("content-issues", { ...issue, kind: "text" }, session.token))).status, 409);
  const next = await report(request("content-issues", { ...issue, version: 1, kind: "text", note: "  " }, session.token));
  assert.equal(next.status, 201);

  const reports = database.prepare(`
    SELECT user_id, lesson_id, lesson_version, step, kind, target_ids_json, note, reported_at
    FROM content_issue_reports ORDER BY id
  `).all();
  assert.equal(reports.length, 2);
  const [listening, reading] = reports;
  assert.equal(listening.user_id, session.userId);
  assert.equal(listening.lesson_id, "starter.01");
  assert.equal(listening.lesson_version, 0);
  assert.equal(listening.kind, "audio");
  assert.equal(listening.note, "第一句尾音较轻。");
  assert.equal(listening.step, "listen");
  assert.deepEqual(JSON.parse(String(listening.target_ids_json)), ["s.starter.01.a", "s.starter.01.b"]);
  const reportedAt = Date.parse(String(listening.reported_at));
  assert.ok(reportedAt >= timestampBeforeReport && reportedAt <= Date.now());
  assert.equal(reading.step, "read");
  assert.equal(reading.note, "");
  assert.ok(JSON.parse(String(reading.target_ids_json)).includes("g.です.名詞"));
});
