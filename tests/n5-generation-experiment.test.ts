import assert from "node:assert/strict";
import { test } from "node:test";
import { buildExperiment, makeProviderRequest, parseExperimentOutput } from "../tools/run-n5-generation-experiment.mjs";

test("比较使用核心课 150 个词形和十个场景，各模型接收相同指令且关闭思考", () => {
  const experiment = buildExperiment();
  assert.equal(experiment.words.length, 150);
  assert.equal(new Set(experiment.words.map(({ form }) => form)).size, 150);
  assert.deepEqual(experiment.words.find(({ form }) => form === "何")?.readings.toSorted(), ["なに", "なん"]);
  assert.equal(experiment.scenarios.length, 10);
  const deepseek = makeProviderRequest("deepseek", experiment.messages, { DEEPSEEK_API_KEY: "test-only" });
  const qwenEnv = {
    DASHSCOPE_HOST: "llm-example.cn-beijing.maas.aliyuncs.com", DASHSCOPE_API_KEY: "test-only",
  };
  const qwen = makeProviderRequest("qwen", experiment.messages, qwenEnv);
  const qwen4 = makeProviderRequest("qwen4-max", experiment.messages, qwenEnv);
  assert.equal(deepseek.endpoint, "https://api.deepseek.com/chat/completions");
  assert.equal(qwen.endpoint, "https://llm-example.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions");
  assert.deepEqual(deepseek.body.messages, qwen.body.messages);
  assert.equal(qwen4.endpoint, qwen.endpoint);
  assert.equal(qwen.body.model, "qwen3.8-flash");
  assert.deepEqual(qwen4.body, { ...qwen.body, model: "qwen4-max" });
  assert.ok("thinking" in deepseek.body && "enable_thinking" in qwen.body);
  assert.deepEqual(deepseek.body.thinking, { type: "disabled" });
  assert.equal(qwen.body.enable_thinking, false);
  for (const request of [deepseek, qwen, qwen4]) {
    assert.ok(request.body.max_tokens <= 2200 && request.body.stream === false);
    assert.ok(!("tools" in request.body));
  }
  assert.throws(() => makeProviderRequest("qwen", experiment.messages, {
    DASHSCOPE_HOST: "llm-example.cn-beijing.maas.aliyuncs.com.evil.example", DASHSCOPE_API_KEY: "test-only",
  }), /北京/);
});

test("只接受各场景一份、每份两到三句的样本，按固定场景顺序输出", () => {
  const { scenarios } = buildExperiment();
  const rows = scenarios.toReversed().map(({ id }) => ({ id, lines: ["これはお茶ですか。", "はい、お茶です。"] }));
  assert.deepEqual(parseExperimentOutput(JSON.stringify({ rows }), scenarios).map(({ id }) => id), scenarios.map(({ id }) => id));
  assert.throws(() => parseExperimentOutput(JSON.stringify(rows), scenarios), /缺少 rows/);
  assert.throws(() => parseExperimentOutput(JSON.stringify({ rows: rows.slice(1) }), scenarios), /10/);
  assert.throws(() => parseExperimentOutput(JSON.stringify({ rows: [rows[1], ...rows.slice(1)] }), scenarios), /重复/);
  assert.throws(() => parseExperimentOutput(JSON.stringify({ rows: [{ ...rows[0], lines: ["これはお茶です。"] }, ...rows.slice(1)] }), scenarios), /两到三/);
});

test("Qwen4-Max 严格输出只改变 JSON 结构约束，仍使用原文指令和非思考参数", () => {
  const { messages, scenarios } = buildExperiment();
  const env = { DASHSCOPE_HOST: "llm-example.cn-beijing.maas.aliyuncs.com", DASHSCOPE_API_KEY: "test-only" };
  const ordinary = makeProviderRequest("qwen4-max", messages, env);
  const strict = makeProviderRequest("qwen4-max", messages, env, scenarios.map(({ id }) => id));
  const { response_format: format, ...strictBody } = strict.body;
  const { response_format: _ordinaryFormat, ...ordinaryBody } = ordinary.body;
  assert.deepEqual(strictBody, ordinaryBody);
  assert.equal(format.type, "json_schema");
  assert.ok("json_schema" in format);
  assert.equal(format.json_schema.strict, true);
  assert.equal(format.json_schema.schema.properties.rows.minItems, 10);
  assert.equal(format.json_schema.schema.properties.rows.maxItems, 10);
});
