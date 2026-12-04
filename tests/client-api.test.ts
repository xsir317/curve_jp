import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { POST as saveWebProfile } from "../src/app/api/profile/route.ts";
import { GET as readWebSession, POST as changeWebSession } from "../src/app/api/session/route.ts";
import { GET as readWebStudy, POST as changeWebStudy } from "../src/app/api/study/route.ts";
import { GET as getStudyAudio, HEAD as headStudyAudio } from "../src/app/api/study/audio/[question]/route.ts";
import { GET as readKanaChart } from "../src/app/api/v1/kana/route.ts";
import { GET as readProgress } from "../src/app/api/v1/progress/route.ts";
import { GET as readListeningCatalog } from "../src/app/api/v1/regular-listening/catalog/route.ts";
import { POST as changeClientSession } from "../src/app/api/v1/session/route.ts";
import { GET as readClientStudy, POST as answerClientStudy } from "../src/app/api/v1/study/route.ts";
import { loadContent } from "../src/content/load.ts";
import { releasedKanaAudioPath } from "../src/content/release-scope.ts";
import { buildKanaChart } from "../src/domain/kana-chart.ts";
import { Accounts } from "../src/server/accounts.ts";
import { getDatabase } from "../src/server/database.ts";
import { getFixedListening } from "../src/server/fixed-listening.ts";

process.env.CURVE_DB_PATH = ":memory:";

function restoreEnvironment(t: TestContext, ...keys: string[]) {
  const previous = keys.map((key) => [key, process.env[key]] as const);
  t.after(() => {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

function request(path: string, { cookie, body, method, range }: {
  cookie?: string;
  body?: object;
  method?: string;
  range?: string;
} = {}) {
  const headers = new Headers();
  if (cookie) headers.set("cookie", cookie);
  if (range) headers.set("range", range);
  if (body) headers.set("content-type", "application/json");
  return new Request(new URL(path, "http://curve.test"), {
    method: method ?? (body ? "POST" : "GET"),
    body: body ? JSON.stringify(body) : undefined,
    headers,
  });
}

function sessionCookie(response: Response) {
  const cookie = response.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie?.startsWith("curve_session="));
  return cookie;
}

test("v1 客户端与旧网页共用登录、课次、进度和受限音频", async (t) => {
  restoreEnvironment(t, "NODE_ENV");
  Object.assign(process.env, { NODE_ENV: "development" });
  const accounts = new Accounts(getDatabase());
  const credentials = { username: "client-api-learner", password: "isolated-test-password" };
  const registration = await changeClientSession(request("/api/v1/session", {
    body: { ...credentials, action: "register", inviteCode: accounts.createInvite() },
  }));
  assert.equal(registration.status, 201);
  const client = sessionCookie(registration);
  const profile = await saveWebProfile(request("/api/profile", { cookie: client, body: { goals: ["jlpt"], minutes: 20, domains: [] } }));
  assert.equal(profile.status, 200);

  const login = await changeWebSession(request("/api/session", { body: { ...credentials, action: "login" } }));
  assert.equal(login.status, 200);
  const web = sessionCookie(login);
  assert.notEqual(client, web);
  const started = await changeWebStudy(request("/api/study", { cookie: web, body: { action: "start" } }));
  assert.equal(started.status, 200);
  const { state } = await started.json();
  assert.equal(state.lesson.question.kind, "learn");
  const resumed = await readClientStudy(request("/api/v1/study", { cookie: client }));
  assert.equal(resumed.status, 200);
  assert.deepEqual((await resumed.json()).lesson, state.lesson);

  const { id, audio } = state.lesson.question;
  const path = { params: Promise.resolve({ question: id }) };
  assert.match(audio, /^\/api\/study\/audio\//);
  assert.equal((await getStudyAudio(request(audio), path)).status, 401);
  const header = await headStudyAudio(request(audio, { cookie: client, method: "HEAD" }), path);
  assert.equal(header.status, 200);
  assert.equal(header.headers.get("content-type"), "audio/mpeg");
  const sample = await getStudyAudio(request(audio, { cookie: client, range: "bytes=0-15" }), path);
  assert.equal(sample.status, 206);
  assert.equal((await sample.arrayBuffer()).byteLength, 16);

  const answered = await answerClientStudy(request("/api/v1/study", {
    cookie: client, body: { action: "answer", questionId: id, responseMs: 400 },
  }));
  assert.equal(answered.status, 200);
  const next = await readWebStudy(request("/api/study", { cookie: web }));
  assert.equal(next.status, 200);
  assert.equal((await next.json()).lesson.position, state.lesson.position + 1);
  assert.equal((await readProgress(request("/api/v1/progress", { cookie: client }))).status, 200);
  assert.equal((await changeClientSession(request("/api/v1/session", { cookie: client, body: { action: "logout" } }))).status, 200);
  const stillLoggedIn = await readWebSession(request("/api/session", { cookie: web }));
  assert.equal((await stillLoggedIn.json()).account.username, credentials.username);
});

test("v1 五十音图公开返回网页版的数据结构和当前范围的录音地址", async (t) => {
  restoreEnvironment(t, "CURVE_CONTENT_SCOPE");
  for (const scope of ["published", "trial"] as const) {
    process.env.CURVE_CONTENT_SCOPE = scope;
    const response = await readKanaChart();
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "application/json");
    const points = loadContent().knowledgePoints.map((item) =>
      item.type === "kana" && item.audio ? { ...item, audio: releasedKanaAudioPath(item.audio, scope) } : item);
    assert.deepEqual(await response.json(), buildKanaChart(points));
  }
});

test("同一学员的多个会话和新旧 JSON 路径共享限流额度", async (t) => {
  let now = Math.ceil(performance.now());
  t.mock.method(performance, "now", () => now);
  const accounts = new Accounts(getDatabase());
  const credentials = { username: "rate-limited-learner", password: "isolated-test-password" };
  const first = accounts.register({ ...credentials, inviteCode: accounts.createInvite() });
  const second = accounts.login(credentials);
  accounts.saveProfile(first.userId, { goals: ["jlpt"], minutes: 20, domains: [] });
  const web = request("/api/study", { cookie: `curve_session=${first.token}` });
  const client = request("/api/v1/study", { cookie: `curve_session=${second.token}` });

  for (let i = 0; i < 6; i++) {
    assert.equal((await readWebStudy(web)).status, 200);
    assert.equal((await readClientStudy(client)).status, 200);
  }
  const refused = await readClientStudy(client);
  assert.equal(refused.status, 429);
  assert.equal(refused.headers.get("Retry-After"), "1");
  now += 1000;
  assert.equal((await readWebStudy(web)).status, 200);
});

test("v1 固定听读目录沿用登录、设置与资格门槛，并直接返回原有目录视图", async (t) => {
  restoreEnvironment(t, "CURVE_CONTENT_SCOPE", "CURVE_REGULAR_MATERIAL");
  const path = "/api/v1/regular-listening/catalog";
  const accounts = new Accounts(getDatabase());
  const { userId, token } = accounts.register({
    username: "client-catalog-learner", password: "isolated-test-password", inviteCode: accounts.createInvite(),
  });
  const cookie = `curve_session=${token}`;
  assert.equal((await readListeningCatalog(request(path))).status, 401);
  assert.equal((await readListeningCatalog(request(path, { cookie }))).status, 409);
  accounts.saveProfile(userId, { goals: ["jlpt"], minutes: 20, domains: [] });
  process.env.CURVE_CONTENT_SCOPE = "published";
  assert.equal((await readListeningCatalog(request(path, { cookie }))).status, 404);
  process.env.CURVE_CONTENT_SCOPE = "trial";
  process.env.CURVE_REGULAR_MATERIAL = "1";
  assert.equal((await readListeningCatalog(request(path, { cookie }))).status, 404);

  const listening = getFixedListening();
  assert.ok(listening);
  const version = `a07f9fd20deeeec7-${"a".repeat(64)}`;
  const unlocked = { eligible: true, materials: [{
    id: "s.n5.full.m.007", version, title: "家族",
    audio: `/api/regular-listening/audio/s.n5.full.m.007/${version}`, playedAt: null,
  }] };
  const view = t.mock.method(listening, "view", (learner: string) => {
    assert.equal(learner, userId);
    return unlocked;
  });
  const response = await readListeningCatalog(request(path, { cookie }));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), unlocked);
  assert.equal(view.mock.callCount(), 1);
});
