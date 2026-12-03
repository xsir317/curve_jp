import assert from "node:assert/strict";
import { test } from "node:test";
import { requestApi } from "../src/app/study-api.ts";

test("网页的 JSON 读取使用 v1，并保留查询、取消信号和缓存设置", async (t) => {
  const today = { today: { newItems: 1 } };
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json(today));
  const { signal } = new AbortController();

  assert.deepEqual(await requestApi("/progress?view=today", undefined, signal), today);
  assert.deepEqual(fetch.mock.calls.map(({ arguments: args }) => args), [
    ["/api/v1/progress?view=today", { cache: "no-store", signal }],
  ]);
});

test("网页写入 v1，保留 JSON 请求和服务端错误提示", async (t) => {
  const error = "请先完成学习设置。";
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ error }, { status: 409 }));
  const { signal } = new AbortController();
  const action = { action: "start" };

  await assert.rejects(requestApi("/study", action, signal), { message: error });
  assert.deepEqual(fetch.mock.calls.map(({ arguments: args }) => args), [
    ["/api/v1/study", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(action),
      signal,
    }],
  ]);
});
