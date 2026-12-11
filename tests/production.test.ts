import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { GET } from "../src/app/api/health/route.ts";
import { register } from "../src/instrumentation.ts";
import { CredentialWindow } from "../src/server/credential-window.ts";

test("生产就绪检查实际启动 SQLite，但只返回状态", async () => {
  const folder = mkdtempSync(join(tmpdir(), "curve-health-"));
  const original = process.env.CURVE_DB_PATH;
  process.env.CURVE_DB_PATH = join(folder, "curve.sqlite");
  try {
    const health = await GET();
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { status: "ok" });
    assert.equal(health.headers.get("cache-control"), "no-store");
  } finally {
    if (original === undefined) delete process.env.CURVE_DB_PATH;
    else process.env.CURVE_DB_PATH = original;
    rmSync(folder, { recursive: true, force: true });
  }
});

test("认证窗口分别限制来源及全容器开销，时间到后恢复", () => {
  const window = new CredentialWindow(2, 3);
  assert.equal(window.take("192.0.2.1", 0), 0);
  assert.equal(window.take("192.0.2.1", 50), 0);
  assert.equal(window.take("192.0.2.1", 1_000), 59);
  assert.equal(window.take("192.0.2.2", 1_000), 0);
  assert.equal(window.take("192.0.2.3", 1_000), 59);
  assert.equal(window.take("192.0.2.1", 60_000), 0);
});

function configure(context: TestContext, env: Record<string, string>) {
  const previous = Object.entries(env).map(([key]) => [key, process.env[key]] as const);
  context.after(() => {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  Object.assign(process.env, env);
}

test("开发环境缺少指定课程包时不就绪，显式轻量模式仍可启动", (context) => {
  configure(context, { NODE_ENV: "development", CURVE_CONTENT_SCOPE: "trial", CURVE_REQUIRED_COURSES: "N1,N2,N3" });
  const logs = context.mock.method(console, "error", () => {});
  assert.equal(GET().status, 503);
  assert.match(String(logs.mock.calls[0].arguments[1]), /N3.*N2.*N1/u);
  delete process.env.CURVE_REQUIRED_COURSES;
  assert.equal(GET().status, 503);
  assert.match(String(logs.mock.calls[1].arguments[1]), /N5.*N4.*N3.*N2.*N1/u);
  process.env.CURVE_REQUIRED_COURSES = "none";
  assert.equal(GET().status, 200);
});

test("生产试用缺少正式课程时不就绪，即使配置了开发课级子集", (context) => {
  configure(context, { NODE_ENV: "production", CURVE_CONTENT_SCOPE: "trial", CURVE_REQUIRED_COURSES: "none" });
  const logs = context.mock.method(console, "error", () => {});
  assert.equal(GET().status, 503);
  assert.match(String(logs.mock.calls[0].arguments[1]), /N5.*N4.*N3.*N2.*N1/u);
});

test("Node 启动钩子报告缺课，保留 503 就绪响应", async (context) => {
  configure(context, { NEXT_RUNTIME: "nodejs", NEXT_PHASE: "phase-development-server", NODE_ENV: "development",
    CURVE_CONTENT_SCOPE: "trial", CURVE_REQUIRED_COURSES: "N4" });
  const logs = context.mock.method(console, "error", () => {});
  await register();
  assert.match(String(logs.mock.calls[0].arguments[1]), /N4 未加载/u);
  assert.equal(GET().status, 503);
});
