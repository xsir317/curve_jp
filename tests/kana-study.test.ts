import assert from "node:assert/strict";
import { test } from "node:test";
import type { LearnerEvent } from "../src/domain/learner.ts";
import {
  gradeKanaAnswer,
  isKanaMastered,
  planKanaDay,
  replayKanaEvents,
  type KanaDimension,
  type KanaItem,
} from "../src/server/kana-study.ts";

const now = new Date("2026-12-01T09:30:00Z");
const earlier = "2026-12-01T09:00:00Z";

function answer(
  item: string,
  dim: KanaDimension,
  outcome: "pass" | "fail" | "hint" = "pass",
  ts = earlier,
): Extract<LearnerEvent, { outcome: unknown }> {
  return { user: "u1", item, dim, outcome, ts, evidence: "strong", modality: "typed" };
}

function kana(form: string, prereq: string[] = []): KanaItem {
  return {
    id: `k.${form}`, type: "kana", form, reading: form, origin: "仮", hint: "发一拍。",
    levels: [], usage: [], corpus_freq: {}, relations: { prereq, confusable: [] },
  };
}

function plan(items: KanaItem[], events: LearnerEvent[], budgetMinutes: number) {
  return planKanaDay({ date: "2026-12-01", now, budgetMinutes, kana: items, mastery: replayKanaEvents(events, "u1", now, items) });
}

test("按时间和维度重放强作答，忽略弱证据、其他学习者和未来事件", () => {
  const firstReading = answer("k.か", "认读");
  const failedReading = answer("k.か", "认读", "fail", "2026-12-01T09:20:00Z");
  const firstListening = answer("k.か", "听辨");
  const clean = [firstReading, firstListening, failedReading];
  const withIgnored: LearnerEvent[] = [
    failedReading,
    firstListening,
    { ...firstReading, evidence: "weak", item: "k.き" },
    { ...firstReading, user: "u2", item: "k.き" },
    { ...firstReading, ts: "2026-12-01T10:00:00Z", item: "k.き" },
    { ...firstReading, item: "w.人.1" },
    firstReading,
  ];
  const items = [kana("か"), kana("き")];
  const mastery = replayKanaEvents(clean, "u1", now, items);
  assert.deepEqual(replayKanaEvents(withIgnored, "u1", now, items), mastery);
  const reading = mastery.find((card) => card.dim === "认读")!;
  const listening = mastery.find((card) => card.dim === "听辨")!;
  assert.equal(reading.lastOutcome, "fail");
  assert.equal(reading.hasPassed, true);
  assert.equal(isKanaMastered(reading), false);
  assert.equal(isKanaMastered(listening), true);
  assert.match(listening.due, /T09:10:00\.000Z$/);
  const later = replayKanaEvents(clean, "u1", new Date("2026-12-31T09:30:00Z"), items);
  assert.ok(later.find((card) => card.dim === "听辨")!.retrievability < listening.retrievability);
});

test("答错和求助同用 Again，首个强答对有更长的复习间隔", () => {
  const items = [kana("か")];
  const [fail] = replayKanaEvents([answer("k.か", "认读", "fail")], "u1", now, items);
  const [hint] = replayKanaEvents([answer("k.か", "认读", "hint")], "u1", now, items);
  const [pass] = replayKanaEvents([answer("k.か", "认读", "pass")], "u1", now, items);
  assert.deepEqual(fail, { ...hint, lastOutcome: "fail" });
  assert.equal(fail.hasPassed, false);
  assert.ok(pass.due > fail.due);
});

test("已有字的未测维度和到期卡优先，剩余预算不足时不拆分新字练习", () => {
  const items = [kana("か"), kana("き"), kana("が", ["k.か"])];
  const events = [answer("k.か", "认读")];
  const short = plan(items, events, 0.5);
  assert.deepEqual(short.steps, [
    { kind: "review", item: "k.か", dim: "听辨" },
    { kind: "review", item: "k.か", dim: "认读" },
  ]);
  assert.equal(short.date, "2026-12-01");
  assert.ok(short.estimatedSeconds <= 30);
  const longer = plan(items, events, 2);
  assert.deepEqual(longer.steps.slice(2), [
    { kind: "learn", item: "k.き" },
    { kind: "practice", item: "k.き", dim: "认读" },
    { kind: "practice", item: "k.き", dim: "听辨" },
  ]);
  assert.deepEqual(longer, plan(items, events, 2));
});

test("清音全部通过后开放浊音，新字应满足先修知识，片假名不编入文字期", () => {
  const items = [kana("か"), kana("き"), kana("が", ["k.か"]), kana("カ", ["k.か"])];
  const firstOnly = [answer("k.か", "认读"), answer("k.か", "听辨")];
  assert.deepEqual(plan(items, firstOnly, 5).steps.filter((x) => x.kind === "learn"), [{ kind: "learn", item: "k.き" }]);
  const allClear = [...firstOnly, answer("k.き", "认读"), answer("k.き", "听辨")];
  assert.deepEqual(plan(items, allClear, 5).steps.filter((x) => x.kind === "learn"), [{ kind: "learn", item: "k.が" }]);
  const forgotBase = [...allClear, answer("k.か", "听辨", "fail", "2026-12-01T09:20:00Z")];
  assert.equal(plan(items, forgotBase, 5).steps.some((x) => x.kind === "learn"), false);
  assert.deepEqual(plan(items, [], 0).steps, []);
});

test("评判罗马字和假名，孤立同音听题接受等价回答，严格模式保留字形区别", () => {
  assert.equal(gradeKanaAnswer("ん", "n"), true);
  assert.equal(gradeKanaAnswer("ン", "n"), true);
  assert.equal(gradeKanaAnswer("を", "o"), true);
  assert.equal(gradeKanaAnswer("を", "wo"), true);
  assert.equal(gradeKanaAnswer("を", "o", false), false);
  assert.equal(gradeKanaAnswer("し", "ＳＩ"), true);
  assert.equal(gradeKanaAnswer("を", "wo", false), true);
  assert.equal(gradeKanaAnswer("ぢ", "di", false), true);
  assert.equal(gradeKanaAnswer("づ", "du", false), true);
  assert.equal(gradeKanaAnswer("ぢ", "じ"), true);
  assert.equal(gradeKanaAnswer("づ", "ず"), true);
  assert.equal(gradeKanaAnswer("ぢ", "ji"), true);
  assert.equal(gradeKanaAnswer("ヅ", "zu"), true);
  assert.equal(gradeKanaAnswer("はなぢ", "hanadi", false), true);
  assert.equal(gradeKanaAnswer("はなぢ", "hanaji", false), false);
  assert.equal(gradeKanaAnswer("つづく", "tsuduku", false), true);
  assert.equal(gradeKanaAnswer("つづく", "tsuzuku", false), false);
  assert.equal(gradeKanaAnswer("お", "ヲ"), true);
  assert.equal(gradeKanaAnswer("お", "を", false), false);
  assert.equal(gradeKanaAnswer("さかな", "SAKANA"), true);
  assert.equal(gradeKanaAnswer("おばあさん", "おばさん"), false);
  assert.equal(gradeKanaAnswer("さっか", "さか"), false);
  assert.equal(gradeKanaAnswer("か", "が"), false);
  assert.equal(gradeKanaAnswer("か", "constructor"), false);
  assert.equal(gradeKanaAnswer("か", "   "), false);
});

test("按罗马字预览判分，末尾 nn 只算一个拨音", () => {
  assert.equal(gradeKanaAnswer("にん", "ninn", false), true);
  assert.equal(gradeKanaAnswer("ニン", "NINN", false), true);
  assert.equal(gradeKanaAnswer("にん", "ＮＩＮＮ", false), true);
  assert.equal(gradeKanaAnswer("ん", "nn"), true);
  assert.equal(gradeKanaAnswer("にんん", "ninn", false), false);
  assert.equal(gradeKanaAnswer("にんん", "nin'n", false), true);
  assert.equal(gradeKanaAnswer("あんない", "annai", false), true);
  assert.equal(gradeKanaAnswer("さんにん", "sannin", false), true);
  assert.equal(gradeKanaAnswer("さんにん", "sanninn", false), true);
  assert.equal(gradeKanaAnswer("になう", "ninau", false), true);
  assert.equal(gradeKanaAnswer("にんあう", "ninau", false), true);
  assert.equal(gradeKanaAnswer("にんあう", "になう", false), false);
  assert.equal(gradeKanaAnswer("になう", "nin'au", false), false);
});

test("只在罗马字的拨音分界与目标读音完全吻合时兼容", () => {
  for (const [expected, keys] of [
    ["まんいち", "manichi"], ["まんいち", "mannichi"], ["まんいち", "MAN’ITI"],
    ["まんいち", "man'ichi"], ["マンイチ", "ｍａｎｎｉｃｈｉ"], ["しんよう", "shinyou"],
    ["ほんやく", "honnyaku"], ["げんいん", "genninn"], ["れんあい", "renai"],
    ["あんない", "annai"], ["あんない", "annnai"], ["さんにん", "sannin"],
    ["おんな", "onnna"], ["まにち", "manichi"], ["まんにち", "mannichi"],
    ["にほんにまんいち", "nihonnimannichi"], ["まんいちとれんあい", "manichitorennai"],
  ]) assert.ok(gradeKanaAnswer(expected, keys, false), keys);
  for (const keys of ["まにち", "まんにち", "マニチ", "manichii", "maichi", "man'ni", "mannnichi", "manichix"]) {
    assert.equal(gradeKanaAnswer("まんいち", keys, false), false, keys);
  }
  assert.equal(gradeKanaAnswer("あんない", "anai", false), false);
  assert.equal(gradeKanaAnswer("まにち", "man’ichi", false), false);
});
