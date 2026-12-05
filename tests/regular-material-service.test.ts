import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadContent } from "../src/content/load.ts";
import { Accounts } from "../src/server/accounts.ts";
import { openDatabase } from "../src/server/database.ts";
import { appendLearnerAttempt, appendLearnerMilestone, appendRegularLearnerEvent, readLearnerEvents, readLearnerEvidence, readRegularCoveredItems } from "../src/server/learner-events.ts";
import { configuredRegularMaterial, createRegularMaterialService } from "../src/server/regular-material.ts";
import { RegularMaterialService } from "../src/server/regular-material-service.ts";
import type { RegularMaterial } from "../src/server/regular-material-scope.ts";
import { openDatabaseWithStudyBridge } from "./fixtures/study-bridge.ts";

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

function setup(context: { after(fn: () => void): void }, output = generated) {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  const accounts = new Accounts(database);
  const user = accounts.register({ username: "regular-a", password: "regular-test-password", inviteCode: accounts.createInvite() }).userId;
  const other = accounts.register({ username: "regular-b", password: "regular-test-password", inviteCode: accounts.createInvite() }).userId;
  let clock = new Date("2026-12-02T03:00:00Z");
  let key = "known-on-december-2";
  let failures = 0;
  let calls = 0;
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

test("常规期小结只展示本人的当天阅读和验证证据", async (context) => {
  const output: RegularMaterial = { ...generated, itemIds: ["w.水.1", "g.です.名詞"],
    targetItemIds: ["g.です.名詞"] };
  const { database, service, user, other, time } = setup(context, output);
  const ts = "2026-12-01T16:05:00.000Z";
  for (const [actor, outcome, item, stamp, reviewDue] of [
    [user, "pass", "w.水.1", ts, false], [user, "fail", "w.お茶.1", ts, true],
    [user, "fail", "w.図書館.1", ts, false], [user, "hint", "w.本.1", ts, false],
    [user, "pass", "w.朝.1", "2026-12-01T15:55:00.000Z", false],
    [other, "pass", "w.部屋.1", ts, false],
  ] as const) {
    appendLearnerAttempt(database, { userId: actor, source: "starter", attemptId: item, occurredAt: stamp,
      responseMs: null, correct: outcome === "pass", reviewDue,
      evidence: { user: actor, item, ts: stamp, dim: "读音", outcome, evidence: "strong", modality: "typed" } });
  }
  await service.prepare(user)?.();
  const id = service.start(user).lesson?.id;
  assert.ok(id);
  time("2026-12-01T15:56:00.000Z");
  service.answer(user, id, 0, "tea");
  time("2026-12-02T03:00:00.000Z");
  service.answer(user, id, 1, "tea");
  appendRegularLearnerEvent(database, { userId: user, materialId: id, itemId: "g.です.名詞", targetId: id,
    occurredAt: ts, kind: "reading_followup", answered: true });
  const next = service.complete(user, id);
  assert.deepEqual(service.view(user).summary, {
    day: "2026-12-02", comprehension: { correct: 1, answered: 2 },
    introduced: ["g.です.名詞"], verified: ["w.水.1"], missedReviews: ["w.お茶.1"], help: ["w.本.1", "g.です.名詞"],
  });
  assert.equal(service.view(other).summary, undefined);
  await next?.();
  time("2026-12-03T03:00:00Z");
  assert.equal(service.view(user).summary, undefined);
});

test("阅读事件保存首次作答、实际接触和当课目标，续做和重试不会写入强证据或重复事件", async (context) => {
  const output: RegularMaterial = { ...generated, itemIds: ["w.水.1", "w.お茶.1", "g.です.名詞"],
    incidentalItemIds: ["w.お茶.1"], targetItemIds: ["g.です.名詞"] };
  const { database, service, dependencies, user, other, time } = setup(context, output);
  await service.prepare(user)?.();
  const lesson = service.start(user).lesson;
  assert.ok(lesson);
  assert.deepEqual(readLearnerEvents(database, user), []);

  service.answer(user, lesson.id, 0, "tea");
  service.answer(user, lesson.id, 0, "water");
  const resumed = new RegularMaterialService(database, dependencies);
  assert.throws(() => resumed.complete(user, lesson.id), /理解题/);
  assert.throws(() => resumed.answer(other, lesson.id, 1, "tea"), /当前/);
  const first = readLearnerEvents(database, user);
  assert.equal(first.length, 1);
  const answer = first[0];
  assert.equal(answer.kind, "reading_answered");
  assert.equal(answer.strength, "weak");
  assert.equal(answer.occurredAt, "2026-12-02T03:00:00.000Z");
  assert.equal(answer.materialId, lesson.id);
  assert.equal(answer.questionIndex, 0);
  assert.equal(answer.optionId, "tea");
  assert.equal(answer.correct, false);

  time("2026-12-02T04:00:00Z");
  resumed.answer(user, lesson.id, 1, "tea");
  assert.ok(resumed.complete(user, lesson.id));
  assert.equal(resumed.complete(user, lesson.id), null);
  const events = readLearnerEvents(database, user);
  assert.deepEqual(events.map(({ kind }) => kind), ["reading_answered", "reading_answered", "reading_completed",
    "reading_exposed", "reading_exposed", "reading_exposed", "reading_introduced"]);
  assert.deepEqual(events.flatMap((event) => event.kind === "reading_exposed" ? [[event.itemId, event.incidental === true]] : []), [
    ["w.水.1", false], ["w.お茶.1", true], ["g.です.名詞", false],
  ]);
  assert.deepEqual(events.flatMap((event) => event.kind === "reading_introduced" ? [event.itemId] : []), ["g.です.名詞"]);
  assert.deepEqual(readRegularCoveredItems(database, user), new Set(["g.です.名詞"]));
  assert.deepEqual(readLearnerEvents(database, other), []);
  assert.deepEqual(readLearnerEvidence(database, user), []);
});

test("退役迁移补录旧预览的答题和已读记录，不推断历史目标或时间", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "curve-regular-events-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const filename = join(directory, "preview.sqlite");
  const prior = openDatabaseWithStudyBridge(filename);
  const accounts = new Accounts(prior);
  const user = accounts.register({ username: "regular-old", password: "regular-test-password", inviteCode: accounts.createInvite() }).userId;
  const original = { ...generated, itemIds: ["w.水.1", "w.お茶.1"], incidentalItemIds: ["w.お茶.1"] };
  const insert = prior.prepare(`INSERT INTO regular_materials (id, user_id, phase, range_key, available_until, payload, answers, completed_day)
    VALUES (?, ?, ?, 'legacy', 0, ?, ?, ?)`);
  insert.run("old-done", user, "completed", JSON.stringify(original), '["water","tea"]', "2026-12-01");
  insert.run("old-active", user, "active", JSON.stringify(generated), '["tea"]', null);
  prior.close();

  const reopened = openDatabase(filename);
  const events = readLearnerEvents(reopened, user);
  assert.deepEqual(events.map(({ kind }) => kind), ["reading_answered", "reading_answered", "reading_completed",
    "reading_exposed", "reading_exposed", "reading_answered"]);
  assert.ok(events.every(({ occurredAt }) => occurredAt === null));
  assert.equal(events.find(({ kind }) => kind === "reading_completed")?.day, "2026-12-01");
  assert.equal(events.at(-1)?.day, null);
  assert.deepEqual(readRegularCoveredItems(reopened, user), new Set(["w.水.1"]));
  reopened.close();

  const repeated = openDatabase(filename);
  try {
    assert.deepEqual(readLearnerEvents(repeated, user), events);
  } finally {
    repeated.close();
  }
});

test("范围变化使待用材料失效，恢复旧课次并防止过期任务覆盖新任务", async (context) => {
  const { service, user, time, revise, defer, calls } = setup(context);
  const release = defer();
  const first = service.prepare(user)?.();
  revise();
  const next = service.prepare(user)?.();
  assert.equal(calls(), 1);
  release();
  await Promise.all([first, next]);
  await service.resumePending();
  assert.equal(calls(), 2);
  assert.equal(service.view(user).phase, "ready");
  time("2026-12-06T03:00:00Z");
  assert.equal(service.view(user).phase, "idle");
  await service.prepare(user)?.();
  const active = service.start(user).lesson?.id;
  revise();
  time("2026-12-09T03:00:00Z");
  assert.equal(service.view(user).lesson?.id, active);
});

test("首次准备及完成后的预生成在回调丢失时可由另一个连接接续，每个请求只领取一次", async (context) => {
  const directory = mkdtempSync(join(tmpdir(), "curve-reading-worker-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const filename = join(directory, "worker.sqlite");
  const request = openDatabase(filename);
  const worker = openDatabase(filename);
  context.after(() => { worker.close(); request.close(); });
  const accounts = new Accounts(request);
  const user = accounts.register({ username: "regular-job", password: "regular-test-password", inviteCode: accounts.createInvite() }).userId;
  let clock = new Date("2026-12-02T03:00:00Z");
  let calls = 0;
  const deps = {
    eligible: (id: string) => id === user,
    plan: () => ({ key: "stable-lesson", generate: async () => { calls++; return generated; } }),
    clock: () => clock,
  };
  const initial = new RegularMaterialService(request, deps);
  const restarted = new RegularMaterialService(worker, deps);
  assert.ok(initial.prepare(user));
  assert.equal(restarted.view(user).phase, "preparing");
  await restarted.resumePending();
  assert.equal(calls, 1);

  const lesson = initial.start(user).lesson;
  assert.ok(lesson);
  initial.answer(user, lesson.id, 0, "water");
  initial.answer(user, lesson.id, 1, "tea");
  const callback = initial.complete(user, lesson.id);
  assert.ok(callback);
  assert.equal(calls, 1);
  assert.equal(restarted.view(user).phase, "done");
  await Promise.all([restarted.resumePending(), initial.resumePending()]);
  assert.equal(calls, 2);
  await callback();
  assert.equal(calls, 2);
  clock = new Date("2026-12-03T03:00:00Z");
  assert.equal(restarted.view(user).phase, "ready");
});

test("恢复工作者尊重未过期租约，过期领取后旧请求无法覆盖材料", async (context) => {
  const { database, service, dependencies, user, defer, time, calls } = setup(context);
  const release = defer();
  const old = service.prepare(user)?.();
  assert.ok(old);
  const newerOutput = { ...generated, lines: [{ text: "新しい資料です。", reading: "あたらしいしりょうです。" }] };
  let recovered = 0;
  const restarted = new RegularMaterialService(database, { ...dependencies,
    plan: () => ({ ...dependencies.plan(), generate: async () => { recovered++; return newerOutput; } }),
  });
  time("2026-12-02T03:03:59Z");
  await restarted.resumePending();
  assert.equal(recovered, 0);
  assert.equal(restarted.view(user).phase, "preparing");
  time("2026-12-02T03:04:01Z");
  await restarted.resumePending();
  assert.equal(recovered, 1);
  release();
  await old;
  assert.equal(calls(), 1);
  assert.equal(restarted.start(user).lesson?.lines[0]?.text, newerOutput.lines[0].text);
});

test("恢复时重新确认学员资格和材料范围", async (context) => {
  const { database, service, dependencies, user, calls } = setup(context);
  assert.ok(service.prepare(user));
  const locked = new RegularMaterialService(database, { ...dependencies, eligible: () => false });
  await locked.resumePending();
  assert.equal(calls(), 0);
  assert.equal(service.view(user).phase, "idle");

  assert.ok(service.prepare(user));
  let resumed = 0;
  const latest = { ...generated, lines: [{ text: "もう一度。", reading: "もういちど。" }] };
  const revised = new RegularMaterialService(database, { ...dependencies,
    plan: () => ({ key: "new-scope", generate: async () => { resumed++; return latest; } }),
  });
  await revised.resumePending();
  assert.equal(calls(), 0);
  assert.equal(resumed, 1);
  assert.equal(revised.start(user).lesson?.lines[0]?.text, latest.lines[0].text);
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
