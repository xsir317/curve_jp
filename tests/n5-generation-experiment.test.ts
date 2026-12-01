import assert from "node:assert/strict";
import { test } from "node:test";
import { buildExperiment, makeProviderRequest, parseExperimentOutput } from "../tools/run-n5-generation-experiment.mjs";

test("比较使用核心课 150 个词形和十个场景，两个候选接收相同指令且关闭思考", () => {
  const experiment = buildExperiment();
  assert.equal(experiment.words.length, 150);
  assert.equal(new Set(experiment.words.map(({ form }) => form)).size, 150);
  assert.deepEqual(experiment.words.find(({ form }) => form === "何")?.readings.toSorted(), ["なに", "なん"]);
  assert.equal(experiment.scenarios.length, 10);
  const deepseek = makeProviderRequest("deepseek", experiment.messages, { DEEPSEEK_API_KEY: "test-only" });
  const qwen = makeProviderRequest("qwen", experiment.messages, {
    DASHSCOPE_HOST: "llm-example.cn-beijing.maas.aliyuncs.com", DASHSCOPE_API_KEY: "test-only",
  });
  assert.equal(deepseek.endpoint, "https://api.deepseek.com/chat/completions");
  assert.equal(qwen.endpoint, "https://llm-example.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions");
  assert.deepEqual(deepseek.body.messages, qwen.body.messages);
  assert.ok("thinking" in deepseek.body && "enable_thinking" in qwen.body);
  assert.deepEqual(deepseek.body.thinking, { type: "disabled" });
  assert.equal(qwen.body.enable_thinking, false);
  for (const request of [deepseek, qwen]) {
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
  assert.throws(() => parseExperimentOutput(JSON.stringify({ rows: rows.slice(1) }), scenarios), /10/);
  assert.throws(() => parseExperimentOutput(JSON.stringify({ rows: [rows[1], ...rows.slice(1)] }), scenarios), /重复/);
  assert.throws(() => parseExperimentOutput(JSON.stringify({ rows: [{ ...rows[0], lines: ["これはお茶です。"] }, ...rows.slice(1)] }), scenarios), /两到三/);
});
