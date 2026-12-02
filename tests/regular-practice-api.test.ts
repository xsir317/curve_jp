import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { GET, POST } from "../src/app/api/regular-practice/route.ts";
import type { RegularPracticeAction } from "../src/domain/regular-practice.ts";
import { Accounts } from "../src/server/accounts.ts";
import { getDatabase } from "../src/server/database.ts";
import { RegularPracticeService } from "../src/server/regular-practice.ts";

test("阅读练习路由要求登录和范围配置，校验动作并调用同一试点服务", async (context) => {
  process.env.CURVE_DB_PATH = ":memory:";
  process.env.CURVE_CONTENT_SCOPE = "published";
  process.env.CURVE_REGULAR_MATERIAL = "1";
  process.env.DASHSCOPE_HOST = "llm-fixture.cn-beijing.maas.aliyuncs.com";
  process.env.DASHSCOPE_API_KEY = "fixture-only";
  const accounts = new Accounts(getDatabase());
  const { token, userId } = accounts.register({ username: "reading-practice-api", password: "reading-practice-test",
    inviteCode: accounts.createInvite() });
  const lessonId = randomUUID();
  const action = { action: "draft", lessonId, input: "試しの文です。" };
  const request = (body?: object, cookie?: string, origin?: string) => new Request(
    `http://curve.test/api/regular-practice?lesson=${lessonId}`, {
      headers: { ...(body && { "content-type": "application/json" }), ...(cookie && { cookie: `curve_session=${cookie}` }),
        ...(origin && { origin }) },
      ...(body && { method: "POST", body: JSON.stringify(body) }),
    });
  assert.equal((await GET(request())).status, 401);
  assert.equal((await GET(request(undefined, token))).status, 409);
  accounts.saveProfile(userId, { goals: ["jlpt"], minutes: 10, domains: [] });
  assert.deepEqual(await (await GET(request(undefined, token))).json(), { production: null, followup: null });
  assert.equal((await POST(request(action, token))).status, 404);
  assert.equal((await POST(request({ ...action, input: " " }, token))).status, 400);
  assert.equal((await POST(request(action, token, "https://other.test"))).status, 403);

  process.env.CURVE_CONTENT_SCOPE = "trial";
  const view = context.mock.method(RegularPracticeService.prototype, "view", (id: string, lesson: string) => {
    assert.equal(id, userId);
    assert.equal(lesson, lessonId);
    return { production: { step: "draft" as const }, followup: null };
  });
  const submit = context.mock.method(RegularPracticeService.prototype, "submit",
    async (id: string, lesson: string, name: RegularPracticeAction, input: string) => {
    assert.deepEqual([id, lesson, name, input], [userId, lessonId, "draft", action.input]);
    return { production: { step: "revision" as const, hint: "请检查句末。" }, followup: null };
  });
  assert.deepEqual(await (await GET(request(undefined, token))).json(), { production: { step: "draft" }, followup: null });
  const response = await POST(request(action, token));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { production: { step: "revision", hint: "请检查句末。" }, followup: null });
  assert.equal(view.mock.callCount(), 1);
  assert.equal(submit.mock.callCount(), 1);
});
