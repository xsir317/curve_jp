import assert from "node:assert/strict";
import { test } from "node:test";
import { POST } from "../src/app/api/session/route.ts";
import { POST as postV1 } from "../src/app/api/v1/session/route.ts";

test("生产认证拒绝缺失或无效的代理来源，不占用正常的来源及全局限流名额", async (t) => {
  const originalMode = process.env.NODE_ENV;
  const originalDatabase = process.env.CURVE_DB_PATH;
  Object.assign(process.env, { NODE_ENV: "production", CURVE_DB_PATH: ":memory:" });
  t.after(() => {
    if (originalMode === undefined) Reflect.deleteProperty(process.env, "NODE_ENV");
    else Object.assign(process.env, { NODE_ENV: originalMode });
    if (originalDatabase === undefined) delete process.env.CURVE_DB_PATH;
    else process.env.CURVE_DB_PATH = originalDatabase;
  });
  const warn = t.mock.method(console, "warn", () => {});
  const login = { action: "login", username: "?", password: "incorrect-password" };
  function request(source?: string, input: object = login, versioned = false) {
    const path = versioned ? "/api/v1/session" : "/api/session";
    const handler = versioned ? postV1 : POST;
    return handler(new Request(new URL(path, "http://curve.test"), {
      method: "POST",
      headers: { "content-type": "application/json", ...(source === undefined ? {} : { "x-curve-client": source }) },
      body: JSON.stringify(input),
    }));
  }

  const missing = await request();
  assert.equal(missing.status, 503);
  assert.equal(missing.headers.get("cache-control"), "no-store");
  assert.equal(missing.headers.get("retry-after"), null);
  assert.deepEqual(await missing.json(), { error: "暂时无法完成，请稍后重试。" });
  for (let attempt = 0; attempt < 25; attempt++) {
    const invalid = await request("192.0.2.1, 192.0.2.2");
    assert.equal(invalid.status, 503);
  }
  const badRegistration = await request("198.51.100.1:49152", {
    action: "register", username: "Example", password: "fake-test-password", inviteCode: "EXAMPLE-ONLY",
  });
  assert.equal(badRegistration.status, 503);
  assert.deepEqual(warn.mock.calls.map(({ arguments: args }) => args), [
    [{ event: "curve.auth.client_source_unavailable", reason: "missing" }],
    ...Array.from({ length: 26 }, () => [{ event: "curve.auth.client_source_unavailable", reason: "invalid" }]),
  ]);

  for (const source of ["192.0.2.1", "2001:db8::1", "192.0.2.3"]) {
    for (let attempt = 0; attempt < 20; attempt++) assert.equal((await request(source, login, attempt % 2 === 0)).status, 401);
    const limited = await request(source, login, true);
    assert.equal(limited.status, 429);
    assert.ok(limited.headers.has("retry-after"));
  }
  assert.equal((await request("192.0.2.4")).status, 429);
  assert.equal((await request(undefined, { action: "logout" })).status, 200);

  Object.assign(process.env, { NODE_ENV: "development" });
  assert.equal((await request()).status, 401);
  assert.equal(warn.mock.callCount(), 27);
});
