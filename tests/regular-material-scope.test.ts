import assert from "node:assert/strict";
import { test } from "node:test";
import { loadContent } from "../src/content/load.ts";
import { buildRegularMaterialScope, composeRegularMaterial, RegularMaterialProposalSchema,
  RegularMaterialScopeError } from "../src/server/regular-material-scope.ts";
import { validateRegularWriting } from "../src/server/regular-free-reading.ts";

const catalog = loadContent();
const locationGrammar = ["g.に.存在場所", "g.が.主語", "g.ます.1"];
const locationWords = ["w.部屋.1", "w.図書館.1", "w.ある.1", "w.水.1", "w.本.1"];
const activityGrammar = ["g.は.主題", "g.で.場所", "g.を.対象", "g.ます.1"];
const foodChoices = { firstPerson: "w.私.1", firstPlace: "w.家.1", firstObject: "w.魚.1",
  secondPerson: "w.友達.1", secondPlace: "w.部屋.1", secondObject: "w.野菜.1" };
const slots = (entries: Record<string, string>) => Object.entries(entries).map(([name, itemId]) => ({ name, itemId }));

test("交通出行使用手段で和目的地に，按各自的正式用法开放", async () => {
  const known = new Set(["w.私.1", "w.友達.1", "w.学校.1", "w.図書館.1", "w.電車.1", "w.行く.1",
    "g.は.主題", "g.ます.1", "g.に.目的地", "g.で.手段"]);
  const scope = buildRegularMaterialScope(catalog, { knownItemIds: known });
  assert.deepEqual(scope.offers.map(({ id }) => id), ["travel-to-places"]);
  const material = composeRegularMaterial(scope, { frameId: "travel-to-places", slots: slots({
    firstPerson: "w.私.1", firstPlace: "w.学校.1", secondPerson: "w.友達.1", secondPlace: "w.図書館.1",
  }) });
  assert.equal(material.lines[0].text, "私は電車で学校に行きます。");
  assert.equal(material.comprehension.length, 2);
  assert.ok(material.itemIds.includes("g.で.手段") && material.itemIds.includes("g.に.目的地"));
  const reading = await validateRegularWriting(catalog, scope.words, known, new Set(["g.で.手段"]), {
    lines: [material.lines[0].text, "友達は図書館に電車で行きます。"],
  });
  assert.equal(reading.lines[1].reading, "ともだちはとしょかんにでんしゃでいきます。");
  const unrelated = new Set([...known].filter((id) => id !== "g.で.手段"));
  unrelated.add("g.で.場所");
  assert.deepEqual(buildRegularMaterialScope(catalog, { knownItemIds: unrelated }).offers, []);
  await assert.rejects(validateRegularWriting(catalog, scope.words, unrelated, new Set(), {
    lines: material.lines.map(({ text }) => text),
  }), /超出.*g\.で\.手段/u);
});

test("只开放学过具体语法用法和已复核词义项的句框，不用同字助词替代", () => {
  const scope = buildRegularMaterialScope(catalog, { knownItemIds: new Set([
    ...locationWords, "g.に.目的地", "g.が.主語", "g.ます.1",
  ]) });
  assert.deepEqual(scope.offers, []);
  const withTarget = buildRegularMaterialScope(catalog, { knownItemIds: new Set([...locationWords, ...locationGrammar.slice(1)]),
    targetItemIds: new Set(["g.に.存在場所"]) });
  assert.deepEqual(withTarget.offers.map(({ id }) => id), ["objects-at-places"]);
  assert.deepEqual(withTarget.offers[0].grammarIds, locationGrammar);
  assert.equal(buildRegularMaterialScope({ knowledgePoints: catalog.knowledgePoints.filter(({ id }) => id !== "w.本.1") },
    { knownItemIds: new Set([...locationWords, ...locationGrammar]) }).offers.length, 0);
});

test("不采信模型的日文、未知词、误用义项、范围外答案、重复槽位或不自然的组合", () => {
  const scope = buildRegularMaterialScope(catalog, { knownItemIds: new Set([...locationWords, ...locationGrammar]) });
  const selection = { firstPlace: "w.部屋.1", firstObject: "w.水.1", secondPlace: "w.図書館.1", secondObject: "w.本.1" };
  const proposal = { frameId: "objects-at-places", slots: slots(selection) };
  assert.ok(RegularMaterialProposalSchema.safeParse(proposal).success);
  assert.equal(RegularMaterialProposalSchema.safeParse({ ...proposal, text: "独自に生成した文章" }).success, false);
  for (const input of [
    { ...proposal, frameId: "unknown" },
    { ...proposal, slots: slots({ ...selection, secondPlace: "w.部屋.1" }) },
    { ...proposal, slots: slots({ ...selection, secondObject: "w.お茶.1" }) },
    { ...proposal, slots: slots({ ...selection, firstObject: "w.本.1" }) },
    { ...proposal, slots: slots({ ...selection, firstObject: "w.居る.1" }) },
    { ...proposal, slots: [...proposal.slots, proposal.slots[0]] },
    { ...proposal, slots: proposal.slots.slice(0, 3) },
  ]) assert.throws(() => composeRegularMaterial(scope, input), RegularMaterialScopeError);
  const chosen = scope.offers[0].combinations[0];
  assert.deepEqual(composeRegularMaterial(scope, { ...proposal, slots: chosen.toReversed() }), composeRegularMaterial(scope, proposal));
});

test("只在次句宾语放一个低负担生词，两道理解题和产出均只针对已覆盖内容", () => {
  const known = ["w.私.1", "w.家.1", "w.魚.1", "w.友達.1", "w.部屋.1", "w.食べる.1", ...activityGrammar];
  const scope = buildRegularMaterialScope(catalog, { knownItemIds: new Set(known) });
  const result = composeRegularMaterial(scope, { frameId: "eat-at-places", slots: slots(foodChoices) });
  assert.throws(() => composeRegularMaterial(scope, { frameId: "eat-at-places",
    slots: slots({ ...foodChoices, firstObject: "w.肉.1" }) }), RegularMaterialScopeError);
  assert.equal(result.kind, "passage");
  assert.deepEqual(result.lines, [
    { text: "私は家で魚を食べます。", reading: "わたしはいえでさかなをたべます。" },
    { text: "友達は部屋で野菜を食べます。", reading: "ともだちはへやでやさいをたべます。" },
  ]);
  assert.deepEqual(result.incidentalItemIds, ["w.野菜.1"]);
  assert.deepEqual(new Set(result.itemIds), new Set([...known, "w.野菜.1"]));
  assert.ok(result.comprehension.every(({ options, prompt, answerId }) => options.length === 2 && !prompt.includes("蔬菜") &&
    options.some(({ id }) => id === answerId) && options.every(({ id, label }) => known.includes(id) && !label.includes("蔬菜"))));
  assert.equal(result.production.reference.text, result.lines[0].text);
  assert.ok(!result.production.itemIds.includes("w.野菜.1"));
});

test("名词判断和学过的读书、吃饭动作使用对应该词的活用与正写假名", () => {
  const all = new Set(catalog.knowledgePoints.map(({ id }) => id));
  const scope = buildRegularMaterialScope(catalog, { knownItemIds: all });
  const nominal = composeRegularMaterial(scope, { frameId: "drinks-by-demonstrative",
    slots: slots({ nearDrink: "w.水.1", farDrink: "w.お茶.1" }) });
  assert.deepEqual(nominal.lines[1], { text: "それはお茶です。", reading: "それはおちゃです。" });
  const food = composeRegularMaterial(scope, { frameId: "eat-at-places", slots: slots(foodChoices) });
  assert.deepEqual(food.lines[0], { text: "私は家で魚を食べます。", reading: "わたしはいえでさかなをたべます。" });
  const reading = composeRegularMaterial(scope, { frameId: "read-at-places", slots: slots({ firstPerson: "w.学生.1",
    firstPlace: "w.図書館.1", secondPerson: "w.友達.1", secondPlace: "w.家.1" }) });
  assert.equal(reading.lines[0].text, "学生は図書館で本を読みます。");
  assert.ok(reading.itemIds.includes("g.で.場所") && !reading.itemIds.includes("g.で.手段"));
  assert.ok(reading.itemIds.includes("w.読む.1"));
});

test("理解题的配对选项含相同词汇，交换正文关系会改变两题的答案", () => {
  const scope = buildRegularMaterialScope(catalog, { knownItemIds: new Set(catalog.knowledgePoints.map(({ id }) => id)) });
  const frames = [
    { id: "drinks-by-demonstrative", selection: { nearDrink: "w.水.1", farDrink: "w.お茶.1" },
      swap: { nearDrink: "w.お茶.1", farDrink: "w.水.1" }, expectedPair: "这个是水，那个是茶" },
    { id: "objects-at-places", selection: { firstPlace: "w.部屋.1", firstObject: "w.水.1",
      secondPlace: "w.図書館.1", secondObject: "w.本.1" },
      swap: { firstObject: "w.本.1", secondObject: "w.水.1" }, expectedPair: "房间里有水，图书馆里有书" },
    { id: "read-at-places", selection: { firstPerson: "w.学生.1", firstPlace: "w.図書館.1",
      secondPerson: "w.友達.1", secondPlace: "w.家.1" },
      swap: { firstPlace: "w.家.1", secondPlace: "w.図書館.1" }, expectedPair: "学生在图书馆，朋友在家" },
    { id: "eat-at-places", selection: foodChoices,
      swap: { firstPlace: "w.部屋.1", secondPlace: "w.家.1" }, expectedPair: "我在家，朋友在房间" },
  ] as const;

  for (const { id, selection, swap, expectedPair } of frames) {
    const both = composeRegularMaterial(scope, { frameId: id, slots: slots(selection) }).comprehension;
    const [pair, inverse] = both;
    assert.equal(both.length, 2, id);
    assert.equal(pair.options.find(({ id }) => id === pair.answerId)?.label, expectedPair, id);
    assert.equal(pair.options.length, 2, id);
    assert.deepEqual([...pair.options[0].label].sort(), [...pair.options[1].label].sort(), id);

    const swapped = composeRegularMaterial(scope, { frameId: id, slots: slots({ ...selection, ...swap }) }).comprehension;
    for (const [index, original] of [pair, inverse].entries()) {
      assert.equal(swapped[index].prompt, original.prompt, id);
      assert.deepEqual(swapped[index].options, original.options, id);
      assert.notEqual(swapped[index].answerId, original.answerId, id);
    }
  }
});
