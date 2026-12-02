import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { createStructuredModel } from "../src/server/structured-model.ts";

const env = { DASHSCOPE_HOST: "llm-example.cn-beijing.maas.aliyuncs.com", DASHSCOPE_API_KEY: "test-api-key" };
const prompt = "今日の例文を生成してください。";
const system = "日本語の教材を作る。";
const row = z.strictObject({ text: z.string().min(1).max(30) });
const schema = z.strictObject({ rows: z.array(row).min(1).max(3) });
const request = { name: "lesson_material", schema, system, prompt };
const material = { rows: [{ text: "パンを食べます。" }] };

function completion(content: string, finishReason = "stop") {
  return Response.json({ choices: [{ finish_reason: finishReason, message: { content } }] });
}

test("使用北京工作空间与默认 Qwen4-Max 请求严格 JSON Schema", async () => {
  const model = createStructuredModel(env, async (url, options) => {
    assert.equal(url, `https://${env.DASHSCOPE_HOST}/compatible-mode/v1/chat/completions`);
    assert.equal(options?.method, "POST");
    assert.equal(options?.redirect, "error");
    assert.equal(options?.cache, "no-store");
    assert.ok(options?.signal instanceof AbortSignal);
    const headers = new Headers(options.headers);
    assert.equal(headers.get("authorization"), `Bearer ${env.DASHSCOPE_API_KEY}`);
    assert.equal(headers.get("content-type"), "application/json");
    const body = JSON.parse(String(options.body));
    assert.equal(body.model, "qwen4-max");
    assert.equal(body.enable_thinking, false);
    assert.equal(body.stream, false);
    assert.deepEqual(body.messages, [{ role: "system", content: system }, { role: "user", content: prompt }]);
    assert.equal(body.response_format.type, "json_schema");
    const spec = body.response_format.json_schema;
    assert.equal(spec.name, request.name);
    assert.equal(spec.strict, true);
    assert.deepEqual(spec.schema.required, ["rows"]);
    assert.equal(spec.schema.additionalProperties, false);
    assert.equal(spec.schema.properties.rows.maxItems, 3);
    assert.equal(spec.schema.properties.rows.items.additionalProperties, false);
    assert.equal(spec.schema.properties.rows.items.properties.text.minLength, 1);
    return completion(JSON.stringify(material));
  });
  assert.deepEqual(await model?.generate(request), material);
});

test("模型名可配置并继续使用同一北京端点和严格 JSON Schema", async () => {
  const configured = { ...env, DASHSCOPE_MODEL: "qwen-quality-test.2026-12-02" };
  let requestedModel: string | undefined;
  const model = createStructuredModel(configured, async (url, options) => {
    assert.equal(url, `https://${env.DASHSCOPE_HOST}/compatible-mode/v1/chat/completions`);
    assert.equal(options?.redirect, "error");
    const body = JSON.parse(String(options?.body));
    requestedModel = body.model;
    assert.equal(body.response_format.type, "json_schema");
    assert.equal(body.response_format.json_schema.strict, true);
    return completion(JSON.stringify(material));
  });
  assert.deepEqual(await model?.generate(request), material);
  assert.equal(requestedModel, configured.DASHSCOPE_MODEL);
  assert.equal(createStructuredModel({ ...configured, DASHSCOPE_HOST: "example.com" }), null);
  assert.equal(createStructuredModel({ ...configured, DASHSCOPE_MODEL: "qwen model" }), null);
});

test("凭证缺失或域名不是确切的官方北京工作空间时停用提供方", () => {
  assert.equal(createStructuredModel({}), null);
  assert.equal(createStructuredModel({ ...env, DASHSCOPE_API_KEY: " " }), null);
  for (const host of [
    "dashscope.aliyuncs.com", `${env.DASHSCOPE_HOST}.example.com`, `https://${env.DASHSCOPE_HOST}`,
    `${env.DASHSCOPE_HOST}:443`, `${env.DASHSCOPE_HOST}/`, `${env.DASHSCOPE_HOST}\n`,
    "llm-example.ap-southeast-1.maas.aliyuncs.com", `example@${env.DASHSCOPE_HOST}`,
  ]) {
    assert.equal(createStructuredModel({ ...env, DASHSCOPE_HOST: host }), null);
  }
});

test("解析模型 JSON 后保留 Zod 的本地验证和转换", async () => {
  const title = z.strictObject({ title: z.string().refine((value) => !value.includes("禁")).transform((value) => value.trim()) });
  const model = createStructuredModel(env, async (_url, options) => {
    const body = JSON.parse(String(options?.body));
    assert.equal(body.response_format.json_schema.schema.properties.title.type, "string");
    return completion(JSON.stringify({ title: " 朝ご飯 " }));
  });
  assert.deepEqual(await model?.generate({ ...request, schema: title }), { title: "朝ご飯" });
  const rejected = createStructuredModel(env, async () => completion('{"title":"禁"}'))!;
  await assert.rejects(rejected.generate({ ...request, schema: title }), /未通过校验/);
});

test("拒绝截断的完成、无效 JSON 和不符合请求结构的内容", async () => {
  for (const reply of [
    completion(JSON.stringify(material), "length"),
    Response.json({ choices: [] }),
    completion('```json\n{"rows":[]}}\n```'),
    completion('{"rows":[{"text":""}]}'),
    completion('{"rows":[{"text":"朝ご飯","extra":"不要"}]}'),
  ]) {
    const model = createStructuredModel(env, async () => reply)!;
    await assert.rejects(model.generate(request), /百炼返回/);
  }
});

test("上游 HTTP 与连接错误不把正文、提示词或凭证带入错误", async () => {
  const sensitive = `${env.DASHSCOPE_API_KEY} ${prompt}`;
  const throttled = createStructuredModel(env, async () => new Response(sensitive, { status: 429 }))!;
  await assert.rejects(throttled.generate(request), { message: "百炼结构化请求失败（HTTP 429）。" });
  const network = createStructuredModel(env, async () => { throw new Error(sensitive); })!;
  await assert.rejects(network.generate(request), { message: "无法连接百炼。" });
});

test("限制实际请求与回复字节数，无效请求不发送到上游", async () => {
  let calls = 0;
  const model = createStructuredModel(env, async () => {
    calls++;
    return new Response(new Uint8Array(1024 * 1024));
  })!;
  await assert.rejects(model.generate({ ...request, prompt: "日".repeat(65_536) }), /请求过长/);
  await assert.rejects(model.generate({ ...request, name: "无效姓名" }), /名称无效/);
  assert.equal(calls, 0);
  await assert.rejects(model.generate(request), /响应过长/);
  assert.equal(calls, 1);
});
