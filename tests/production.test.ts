import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { GET } from "../src/app/api/health/route.ts";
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
