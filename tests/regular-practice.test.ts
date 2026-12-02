import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { loadContent } from "../src/content/load.ts";
import { Accounts } from "../src/server/accounts.ts";
import { openDatabase } from "../src/server/database.ts";
import { appendLearnerAttempt, readLearnerEvents, readLearnerEvidence } from "../src/server/learner-events.ts";
import type { RegularMaterial } from "../src/server/regular-material-scope.ts";
import { RegularPracticeService } from "../src/server/regular-practice.ts";
import type { StructuredModel } from "../src/server/structured-model.ts";

const target = "g.です.名詞";
const occurredAt = "2026-12-02T09:00:00.000Z";
const reference = { text: "これは水です。", reading: "これはみずです。" };
const material: RegularMaterial = {
  kind: "sentence", lines: [reference], itemIds: [target], incidentalItemIds: [],
  comprehension: [{ prompt: "哪一项？", options: [{ id: "a", label: "甲" }, { id: "b", label: "乙" }], answerId: "a" }],
  production: { prompt: "用礼貌写法表达「这是水」。", reference, itemIds: [target] },
};

function setup(context: { after(close: () => void): void }, fixture = material, catalog = loadContent()) {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  const accounts = new Accounts(database);
  const register = (username: string) => accounts.register({ username, password: "reviewed-practice-test",
    inviteCode: accounts.createInvite() }).userId;
  const user = register("practice-owner");
  const other = register("practice-other");
  const id = randomUUID();
  database.prepare(`INSERT INTO regular_materials (id, user_id, phase, range_key, available_until, payload, answers)
    VALUES (?, ?, 'active', 'fixture', 0, ?, '["a"]')`).run(id, user, JSON.stringify(fixture));
  const prompts: string[] = [];
  const replies: unknown[] = [];
  const model: StructuredModel = {
    async generate({ schema, prompt }) {
      prompts.push(prompt);
      return schema.parse(await replies.shift());
    },
  };
  const practice = () => new RegularPracticeService(database, catalog, model, () => new Date(occurredAt));
  return { database, user, other, id, service: practice(), practice, replies, prompts };
}

test("首稿只返回可执行的提示，修改一次后显示参考，记录弱证据并可刷新和重试", async (context) => {
  const { database, service, practice, id, user, replies, prompts, other } = setup(context);
  const firstSubmission = "  最初の入力  ";
  const secondSubmission = "変更した入力";
  appendLearnerAttempt(database, { userId: user, source: "starter", attemptId: "practice-proof", occurredAt, correct: true,
    responseMs: 500, evidence: { user, item: target, dim: "产出", outcome: "pass", evidence: "strong", modality: "typed", ts: occurredAt } });
  assert.equal(service.view(user, id).production?.step, "draft");
  assert.throws(() => service.view(other, id), /当前/);
  await assert.rejects(service.submit(user, id, "revision", secondSubmission), /初次|首稿/);

  replies.push({ issue: "predicate", itemId: target });
  const initial = await service.submit(user, id, "draft", firstSubmission);
  assert.equal(initial.production?.step, "revision");
  assert.match(initial.production?.hint ?? "", /句末/);
  assert.ok(!JSON.stringify(initial).includes(reference.text));
  assert.match(prompts[0], /审核讲解/);
  assert.match(prompts[0], /hasPassed|lastOutcome/);
  assert.ok(!prompts[0].includes(reference.text));
  assert.deepEqual(practice().view(user, id), initial);
  assert.deepEqual(await service.submit(user, id, "draft", "同一阶段重复提交"), initial);
  assert.equal(prompts.length, 1);

  replies.push({ issue: "none", itemId: null });
  const final = await service.submit(user, id, "revision", secondSubmission);
  assert.equal(final.production?.step, "reviewed");
  assert.deepEqual(final.production?.reference, reference);
  assert.ok(final.production?.explanation);
  assert.deepEqual(await service.submit(user, id, "revision", "重复修改"), final);
  assert.equal(prompts.length, 2);
  const events = readLearnerEvents(database, user);
  assert.deepEqual(events.map(({ kind }) => kind), ["attempt", "production_hinted", "production_revised"]);
  assert.ok(events.slice(1).every((event) => "strength" in event && event.strength === "weak"));
  assert.ok(events[1].kind === "production_hinted" && events[2].kind === "production_revised");
  assert.equal(events[1].wrongText, firstSubmission);
  assert.equal(events[2].wrongText, undefined);
  assert.equal(readLearnerEvidence(database, user).length, 1);
});

test("追问沿用当前材料的已审讲解，重复提交不再调用模型，刷新可读并仅记弱信号", async (context) => {
  const { database, service, practice, id, user, other, replies, prompts } = setup(context);
  const question = "这个结尾为什么礼貌？";
  const answer = "这个句尾把前面的名词用作礼貌的判断。";
  replies.push({ supported: true, answer });
  await assert.rejects(service.submit(other, id, "followup", question), /当前/);
  assert.ok(service.view(user, id).followup?.topic);
  const state = await service.submit(user, id, "followup", question);
  assert.equal(state.followup?.answer, answer);
  assert.deepEqual(practice().view(user, id), state);
  assert.deepEqual(await service.submit(user, id, "followup", "另一次"), state);
  assert.equal(prompts.length, 1);
  assert.match(prompts[0], /审核讲解/);
  assert.match(prompts[0], /これは水です。/);
  const [event] = readLearnerEvents(database, user);
  assert.ok(event.kind === "reading_followup");
  assert.equal(event.itemId, target);
  assert.equal(event.strength, "weak");
  assert.ok(!JSON.stringify(event).includes(question));
  assert.ok(!JSON.stringify(event).includes(answer));
});

test("讲解版本变化后关闭试点，旧阅读仍保留；过期外部回答不能写入事件", async (context) => {
  const { database, user, id, replies, service, prompts } = setup(context);
  const altered = loadContent();
  const explanation = altered.explanations.find(({ id }) => id === "exp.g.です.名詞");
  assert.ok(explanation);
  explanation.body += "文字变化";
  const model: StructuredModel = { async generate() { throw new Error("unsupported content submitted"); } };
  const changed = new RegularPracticeService(database, altered, model, () => new Date(occurredAt));
  assert.deepEqual(changed.view(user, id), { production: null, followup: null });
  await assert.rejects(changed.submit(user, id, "draft", "不能进入模型"), /审核|开放/);

  const delayed = Promise.withResolvers<unknown>();
  replies.push(delayed.promise);
  const first = service.submit(user, id, "followup", "还能问吗？");
  await assert.rejects(service.submit(user, id, "followup", "这是重复请求"), /处理/);
  assert.equal(prompts.length, 1);
  database.prepare("UPDATE regular_materials SET phase = 'completed', completed_day = '2026-12-02' WHERE id = ?").run(id);
  delayed.resolve({ supported: true, answer: "不应再写入。" });
  await assert.rejects(first, /当前/);
  assert.deepEqual(readLearnerEvents(database, user), []);
});

test("追问即使从模型收到完整参考句也只返回讲解范围提示", async (context) => {
  const { database, service, id, user, replies } = setup(context);
  replies.push({ supported: true, answer: `完整答案为「${reference.text}」` });
  const state = await service.submit(user, id, "followup", "请直接给出练习答案。");
  assert.ok(!JSON.stringify(state).includes(reference.text));
  const [event] = readLearnerEvents(database, user);
  assert.ok(event.kind === "reading_followup");
  assert.equal(event.answered, false);
});
