import assert from "node:assert/strict";
import { test } from "node:test";
import { GET as GETAudio, HEAD as HEADAudio } from "../src/app/api/n5-study/audio/[question]/route.ts";
import { GET, POST } from "../src/app/api/n5-study/route.ts";
import { Accounts } from "../src/server/accounts.ts";
import { getDatabase } from "../src/server/database.ts";

test("N5 日课接口要求登录与学习设置，并保护开课和作答", async () => {
  process.env.CURVE_DB_PATH = ":memory:";
  process.env.CURVE_CONTENT_SCOPE = "published";
  process.env.CURVE_REGULAR_MATERIAL = "1";
  const accounts = new Accounts(getDatabase());
  const { token, userId } = accounts.register({ username: "n5-study-api", password: "n5-study-secret",
    inviteCode: accounts.createInvite() });

  function request(body?: object, cookie?: string, origin?: string) {
    return new Request("http://curve.test/api/n5-study", {
      headers: { ...(body && { "content-type": "application/json" }), ...(cookie && { cookie: `curve_session=${cookie}` }),
        ...(origin && { origin }) },
      ...(body && { method: "POST", body: JSON.stringify(body) }),
    });
  }

  assert.equal((await GET(request())).status, 401);
  assert.equal((await GET(request(undefined, token))).status, 409);
  accounts.saveProfile(userId, { goals: ["jlpt"], minutes: 10, domains: [] });

  const start = { action: "start" };
  const locked = await GET(request(undefined, token));
  assert.equal(locked.status, 200);
  assert.equal(locked.headers.get("cache-control"), "no-store");
  assert.equal((await locked.json()).phase, "locked");
  assert.equal((await POST(request(start, token))).status, 404);
  assert.equal((await POST(request({ action: "reveal", sessionId: "session", stepId: "step" }, token))).status, 404);
  assert.equal((await POST(request(start, token, "https://other.test"))).status, 403);
  assert.equal((await POST(request({ action: "answer" }, token))).status, 400);
  assert.equal((await POST(request({ action: "reveal", sessionId: "session" }, token))).status, 400);
  const audio = { params: Promise.resolve({ question: "question" }) };
  assert.equal((await GETAudio(request(), audio)).status, 401);
  assert.equal((await HEADAudio(request(undefined, token), audio)).status, 404);
});
