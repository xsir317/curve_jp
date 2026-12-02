import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { loadContent } from "../src/content/load.ts";
import { createRegularMaterialPlan } from "../src/server/regular-material-generator.ts";
import type { StructuredModel } from "../src/server/structured-model.ts";

const catalog = loadContent();
const allItems = new Set(catalog.knowledgePoints.map(({ id }) => id));
const firstLessons = new Set(catalog.starterLessons.slice(0, 3).flatMap(({ targets }) => targets));
const drinks = ["それはお茶です。", "これは水です。"];
const domains = ["生活"];

test("主路径接受严格 JSON 返回的原创三句阅读，假名、范围和关系题由服务端生成", async () => {
  const lines = ["先生は水を学校で飲みます。", "学生は家でお茶を飲みます。", "これは本です。"];
  const targetItemIds = new Set(["w.先生.1"]);
  const knownItemIds = new Set([...allItems].filter((id) => !targetItemIds.has(id)));
  const model: StructuredModel = {
    async generate({ name, schema, system, prompt }) {
      assert.match(name, /^curve_regular_material/u);
      assert.match(system, /自由/u);
      const { $schema: _version, ...wireSchema } = z.toJSONSchema(schema, { io: "input" });
      assert.deepEqual(wireSchema, {
        type: "object", additionalProperties: false, required: ["lines"],
        properties: { lines: { type: "array", minItems: 2, maxItems: 3,
          items: { type: "string", minLength: 1, maxLength: 100 } } },
      });
      assert.match(prompt, /生活/u);
      assert.match(prompt, /w\.先生\.1/u);
      assert.equal(schema.safeParse({ lines, itemIds: ["g.です.過去"] }).success, false);
      return schema.parse({ lines });
    },
  };
  const plan = createRegularMaterialPlan({ catalog, knownItemIds, targetItemIds, domains, model });
  assert.ok(plan);
  const result = await plan.generate();
  assert.deepEqual(result.lines.map(({ text }) => text), lines);
  assert.equal(result.lines[0].reading, "せんせいはみずをがっこうでのみます。");
  assert.deepEqual(result.targetItemIds, ["w.先生.1"]);
  assert.deepEqual(result.incidentalItemIds, []);
  assert.ok(!("audio" in result));
  const pair = result.comprehension[0];
  assert.equal(pair.options.find(({ id }) => id === pair.answerId)?.label, "老师在学校，学生在家");
  assert.deepEqual([...pair.options[0].label].sort(), [...pair.options[1].label].sort());
});

test("超纲语法带具体句子重写，接受重写后的正文并记录诊断", async () => {
  const requests: string[] = [];
  const diagnostics: unknown[] = [];
  const model: StructuredModel = {
    modelId: "qwen-test",
    async generate({ schema, prompt }) {
      requests.push(prompt);
      return schema.parse({ lines: requests.length === 1 ? ["それはお茶ですから。", drinks[1]] : drinks });
    },
  };
  const plan = createRegularMaterialPlan({ catalog, knownItemIds: firstLessons, domains, model,
    diagnose: (diagnostic) => diagnostics.push(diagnostic) });
  assert.ok(plan);
  assert.deepEqual((await plan.generate()).lines.map(({ text }) => text), drinks);
  assert.equal(requests.length, 2);
  assert.match(requests[1], /语法.*それはお茶ですから。/su);
  assert.deepEqual(diagnostics, [{ model: "qwen-test", rewrites: 1, fallback: false }]);
});

test("连续超纲词使用经审核的确定性句框，范围外词不进入正文", async () => {
  const requests: string[] = [];
  const diagnostics: unknown[] = [];
  const model: StructuredModel = {
    modelId: "qwen-test",
    async generate({ schema, prompt }) {
      requests.push(prompt);
      return schema.parse({ lines: ["それは山です。", drinks[1]] });
    },
  };
  const plan = createRegularMaterialPlan({ catalog, knownItemIds: firstLessons, domains, model,
    diagnose: (diagnostic) => diagnostics.push(diagnostic) });
  assert.ok(plan);
  const first = await plan.generate();
  assert.equal(requests.length, 2);
  assert.match(requests[1], /词.*山/su);
  assert.ok(first.lines.every(({ text }) => !text.includes("山")));
  assert.deepEqual(first, await plan.generate());
  assert.deepEqual(diagnostics, Array.from({ length: 2 }, () => ({ model: "qwen-test", rewrites: 1, fallback: true })));
});

test("生词只可作后续动作句的已复核宾语，关系题和产出不依赖该词", async () => {
  const knownItemIds = new Set([...allItems].filter((id) => id !== "w.お茶.1"));
  const model: StructuredModel = {
    async generate({ schema }) {
      return schema.parse({ lines: ["先生は学校で水を飲みます。", "友達は部屋でお茶を飲みます。"] });
    },
  };
  const plan = createRegularMaterialPlan({ catalog, knownItemIds, domains, model, diagnose: () => {} });
  assert.ok(plan);
  const result = await plan.generate();
  assert.deepEqual(result.incidentalItemIds, ["w.お茶.1"]);
  assert.ok(result.comprehension.every(({ prompt, options }) => !prompt.includes("茶") && options.every(({ label }) => !label.includes("茶"))));
  assert.ok(!result.production.itemIds.includes("w.お茶.1"));
});
