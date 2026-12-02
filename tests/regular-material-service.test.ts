import assert from "node:assert/strict";
import { test } from "node:test";
import { loadContent } from "../src/content/load.ts";
import { Accounts } from "../src/server/accounts.ts";
import { openDatabase } from "../src/server/database.ts";
import { appendLearnerMilestone } from "../src/server/learner-events.ts";
import { configuredRegularMaterial, createRegularMaterialService } from "../src/server/regular-material.ts";
import { RegularMaterialService } from "../src/server/regular-material-service.ts";
import type { RegularMaterial } from "../src/server/regular-material-scope.ts";

const generated: RegularMaterial = {
  kind: "dialogue",
  lines: [
    { text: "これは水ですか。", reading: "これはみずですか。" },
    { text: "これはお茶です。", reading: "これはおちゃです。" },
  ],
  itemIds: ["w.水.1"], incidentalItemIds: [],
  comprehension: [
    { prompt: "确认的是哪种饮品？", options: [{ id: "tea", label: "茶" }, { id: "water", label: "水" }], answerId: "water" },
    { prompt: "实际是哪种饮品？", options: [{ id: "tea", label: "茶" }, { id: "water", label: "水" }], answerId: "tea" },
  ],
  production: { prompt: "请说明这是水。", reference: { text: "これは水です。", reading: "これはみずです。" }, itemIds: ["w.水.1"] },
};

function setup(context: { after(fn: () => void): void }) {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  const accounts = new Accounts(database);
  const user = accounts.register({ username: "regular-a", password: "regular-test-password", inviteCode: accounts.createInvite() }).userId;
  const other = accounts.register({ username: "regular-b", password: "regular-test-password", inviteCode: accounts.createInvite() }).userId;
  let clock = new Date("2026-12-02T03:00:00Z");
  let key = "known-on-december-2";
  let failures = 0;
  let calls = 0;
  const output = generated;
  let generate = async () => output;
  const dependencies = {
    eligible: (id: string) => id === user,
    plan: () => ({ key, generate: async () => {
      calls++;
      if (failures-- > 0) throw new Error("fixture failure");
      return generate();
    } }),
    clock: () => clock,
  };
  const service = new RegularMaterialService(database, dependencies);
  return {
    database, service, dependencies, user, other,
    time: (at: string) => { clock = new Date(at); },
    revise: () => { key += "-changed"; },
    failOnce: () => { failures = 1; },
    defer: () => {
      const { promise, resolve } = Promise.withResolvers<typeof output>();
      generate = () => promise;
      return () => resolve(output);
    },
    calls: () => calls,
  };
}

test("后台准备去重，开始后直接阅读，答题前保留答案在服务端", async (context) => {
  const { database, service, dependencies, user, other, calls } = setup(context);
  assert.equal(service.view(other).phase, "locked");
  assert.equal(service.prepare(other), null);
  const job = service.prepare(user);
  assert.ok(job);
  assert.equal(calls(), 0);
  assert.equal(service.view(user).phase, "preparing");
  assert.equal(service.prepare(user), null);
  await job();
  assert.equal(calls(), 1);
  assert.equal(service.view(user).phase, "ready");

  const started = service.start(user);
  assert.equal(started.phase, "active");
  const lesson = started.lesson;
  assert.ok(lesson);
  assert.equal(lesson.step, "read");
  assert.equal(lesson.lines[0]?.text, "これは水ですか。");
  assert.ok(!("audio" in lesson));
  assert.equal(database.prepare("SELECT audio FROM regular_materials WHERE id = ?").get(lesson.id)?.audio, null);
  assert.deepEqual(new RegularMaterialService(database, dependencies).view(user), started);

  assert.ok(!JSON.stringify(started).includes("answerId"));
  assert.throws(() => service.answer(user, lesson.id, 1, "tea"), /当前/);
  assert.equal(service.answer(user, lesson.id, 0, "tea").lesson?.comprehension?.[0]?.correct, false);
  assert.equal(service.answer(user, lesson.id, 1, "tea").lesson?.productionPrompt, generated.production.prompt);
  assert.ok(!JSON.stringify(service.view(user)).includes("reference"));
});

test("旧听读断点从正文恢复，已存录音不进入接口响应", (context) => {
  const { database, service, user } = setup(context);
  database.prepare(`INSERT INTO regular_materials (id, user_id, phase, range_key, available_until, payload, audio, visible, answers)
    VALUES (?, ?, 'active', 'legacy', 0, ?, ?, 0, '["water"]')`)
    .run("legacy-lesson", user, JSON.stringify(generated), Uint8Array.of(1, 2, 3));
  const reading = service.view(user);
  assert.equal(reading.lesson?.step, "read");
  assert.equal(reading.lesson?.lines[0]?.text, generated.lines[0].text);
  assert.ok(reading.lesson && !("audio" in reading.lesson));
  assert.equal(reading.lesson?.comprehension[0]?.selected, "water");
  assert.equal(service.answer(user, "legacy-lesson", 1, "tea").lesson?.step, "practice");
});

test("完成阅读后准备下一份，同一天保留完成状态，到次日接续预生成材料", async (context) => {
  const { service, user, time, calls } = setup(context);
  await service.prepare(user)?.();
  const lesson = service.start(user).lesson;
  assert.ok(lesson);
  assert.throws(() => service.complete(user, lesson.id), /理解题/);
  service.answer(user, lesson.id, 0, "water");
  service.answer(user, lesson.id, 1, "tea");
  const next = service.complete(user, lesson.id);
  assert.ok(next);
  assert.equal(service.complete(user, lesson.id), null);
  assert.equal(service.start(user).phase, "done");
  await next();
  assert.equal(calls(), 2);
  assert.equal(service.view(user).phase, "done");
  time("2026-12-03T03:00:00Z");
  assert.equal(service.view(user).phase, "ready");
  assert.notEqual(service.start(user).lesson?.id, lesson.id);
});

test("范围变化使待用材料失效，恢复旧课次并防止过期任务覆盖新任务", async (context) => {
  const { service, user, time, revise, defer } = setup(context);
  const release = defer();
  const first = service.prepare(user)?.();
  revise();
  const next = service.prepare(user)?.();
  release();
  await Promise.all([first, next]);
  assert.equal(service.view(user).phase, "ready");
  time("2026-12-06T03:00:00Z");
  assert.equal(service.view(user).phase, "idle");
  await service.prepare(user)?.();
  const active = service.start(user).lesson?.id;
  revise();
  time("2026-12-09T03:00:00Z");
  assert.equal(service.view(user).lesson?.id, active);
});

test("生成失败保留可重试状态，等待后可以重新准备", async (context) => {
  const { service, user, time, failOnce, calls } = setup(context);
  failOnce();
  await service.prepare(user)?.();
  assert.equal(service.view(user).phase, "failed");
  assert.equal(service.prepare(user), null);
  time("2026-12-02T03:01:00Z");
  await service.prepare(user)?.();
  assert.equal(service.view(user).phase, "ready");
  assert.equal(calls(), 2);
});

test("试用需显式配置，并以本人完成 25 节核心起步课及平假名出口为准", async (context) => {
  const { database, user, other } = setup(context);
  const env = { CURVE_REGULAR_MATERIAL: "1", CURVE_CONTENT_SCOPE: "trial", DASHSCOPE_API_KEY: "fixture-only",
    DASHSCOPE_HOST: "llm-example.cn-beijing.maas.aliyuncs.com" };
  assert.ok(configuredRegularMaterial(env));
  assert.equal(configuredRegularMaterial({ ...env, CURVE_REGULAR_MATERIAL: undefined }), null);
  assert.equal(configuredRegularMaterial({ ...env, CURVE_CONTENT_SCOPE: "published" }), null);
  assert.equal(configuredRegularMaterial({ ...env, DASHSCOPE_API_KEY: undefined }), null);

  const catalog = loadContent();
  const sampleWord = catalog.knowledgePoints.find((item) => item.type === "word");
  assert.ok(sampleWord);
  const words = Array.from({ length: 150 }, (_, index) => ({ ...sampleWord, id: `fixture.word.${index}`, form: `例${index}` }));
  const starter = catalog.starterLessons[0];
  const extra = Array.from({ length: 22 }, (_, index) => ({ ...starter,
    id: `starter.${String(index + 4).padStart(2, "0")}`, targets: index === 0 ? words.map(({ id }) => id) : [] }));
  const core = { ...catalog, knowledgePoints: [...catalog.knowledgePoints, ...words], starterLessons: [...catalog.starterLessons, ...extra] };
  const clock = () => new Date("2026-12-02T03:00:00Z");
  const model = {
    async generate<T>({ schema, prompt }: { schema: import("zod").ZodType<T>; prompt: string }) {
      const { offers } = JSON.parse(prompt);
      return schema.parse({ frameId: offers[0].id, slots: offers[0].combinations[0] });
    },
  };
  const service = createRegularMaterialService(database, core, model, clock);
  const occurredAt = clock().toISOString();
  for (const { id } of core.starterLessons) {
    if (id === "starter.25") continue;
    appendLearnerMilestone(database, { userId: user, kind: "starter_completed", targetId: id, occurredAt });
  }
  assert.equal(service.view(user).phase, "locked");
  appendLearnerMilestone(database, { userId: user, kind: "starter_completed", targetId: "starter.25", occurredAt });
  assert.equal(service.view(user).phase, "locked");
  appendLearnerMilestone(database, { userId: user, kind: "exit_passed", targetId: "saved-hiragana-exit", occurredAt });
  assert.equal(createRegularMaterialService(database, catalog, model, clock).view(user).phase, "locked");
  assert.equal(service.view(other).phase, "locked");
  assert.equal(service.view(user).phase, "idle");
  await service.prepare(user)?.();
  assert.equal(service.view(user).phase, "ready");
});
