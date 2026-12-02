import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { loadContent } from "../src/content/load.ts";
import { createRegularMaterialPlan } from "../src/server/regular-material-generator.ts";
import { RegularMaterialScopeError, type RegularFrameOffer } from "../src/server/regular-material-scope.ts";
import type { RuntimeSpeech } from "../src/server/runtime-speech.ts";
import type { StructuredModel } from "../src/server/structured-model.ts";

const catalog = loadContent();
const knownItemIds = new Set(catalog.starterLessons.filter(({ id }) => /^starter\.0[1-3]$/u.test(id))
  .flatMap(({ targets }) => targets));
const targetItemIds = new Set(["g.です.名詞"]);
const domains = ["生活"];
const drinkSlots = [
  { name: "nearDrink", itemId: "w.水.1" },
  { name: "farDrink", itemId: "w.お茶.1" },
];

test("未开放句框触发一次重写，选中提示里的可用组合后才配音", async () => {
  const calls: string[] = [];
  const proposals: string[] = [];
  const audio = Uint8Array.of(1, 2, 3);
  const synthesisInputs: Parameters<RuntimeSpeech["synthesize"]>[0][] = [];
  const model: StructuredModel = {
    async generate({ name, schema, system, prompt }) {
      calls.push("model");
      proposals.push(prompt);
      assert.equal(name, "curve_regular_material");
      assert.ok(system.includes("槽位"));
      const { $schema: _version, ...wireSchema } = z.toJSONSchema(schema, { io: "input" });
      assert.deepEqual(wireSchema, {
        type: "object", additionalProperties: false, required: ["frameId", "slots"],
        properties: {
          frameId: { type: "string", minLength: 1, maxLength: 64 },
          slots: { type: "array", minItems: 2, maxItems: 6,
            items: { type: "object", additionalProperties: false, required: ["name", "itemId"],
              properties: { name: { type: "string", minLength: 1, maxLength: 32 },
                itemId: { type: "string", minLength: 1, maxLength: 128 } } } },
        },
      });
      const offered = JSON.parse(prompt.slice(prompt.indexOf("{"))) as {
        domains: string[]; targets: string[]; offers: RegularFrameOffer[];
      };
      assert.deepEqual(offered.domains, domains);
      assert.deepEqual(offered.targets, [...targetItemIds]);
      const unavailable = "cause-clause";
      assert.ok(!offered.offers.some(({ id }) => id === unavailable));
      if (proposals.length === 1) return schema.parse({ frameId: unavailable, slots: drinkSlots });

      assert.match(prompt, /^上一份计划未通过范围校验/u);
      assert.equal(prompt.slice(prompt.indexOf("{")), proposals[0]);
      const drink = offered.offers.find(({ id }) => id === "drinks-by-demonstrative");
      assert.ok(drink);
      const slots = drink.combinations.find((choices) => choices.every(({ name, itemId }) =>
        drinkSlots.some((choice) => choice.name === name && choice.itemId === itemId)));
      assert.ok(slots);
      return schema.parse({ frameId: drink.id, slots });
    },
  };
  const speech: RuntimeSpeech = {
    async synthesize(input) {
      calls.push("speech");
      synthesisInputs.push(input);
      return audio;
    },
  };
  const plan = createRegularMaterialPlan({ catalog, knownItemIds, targetItemIds, domains, model, speech });
  assert.ok(plan);
  assert.deepEqual(calls, []);
  const result = await plan.generate();
  assert.deepEqual(calls, ["model", "model", "speech"]);
  assert.deepEqual(result.audio, audio);
  assert.deepEqual(result.material.lines, [
    { text: "これは水です。", reading: "これはみずです。", spoken: "これわみずです。" },
    { text: "それはお茶です。", reading: "それはおちゃです。", spoken: "それわおちゃです。" },
  ]);
  assert.deepEqual(synthesisInputs, [{ text: "これは水です。それはお茶です。",
    reading: "これはみずです。それはおちゃです。", spoken: "これわみずです。それわおちゃです。" }]);
});

test("连续两份范围外提案用尽重写机会，未送出配音请求", async () => {
  let modelCalls = 0;
  let speechCalls = 0;
  const model: StructuredModel = {
    async generate({ schema }) {
      modelCalls++;
      return schema.parse({ frameId: "cause-clause", slots: drinkSlots });
    },
  };
  const speech: RuntimeSpeech = {
    async synthesize() {
      speechCalls++;
      return new Uint8Array();
    },
  };
  const plan = createRegularMaterialPlan({ catalog, knownItemIds, targetItemIds, domains, model, speech });
  assert.ok(plan);
  await assert.rejects(plan.generate(), RegularMaterialScopeError);
  assert.equal(modelCalls, 2);
  assert.equal(speechCalls, 0);
});
