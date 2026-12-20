import assert from "node:assert/strict";
import { test } from "node:test";
import r1 from "../content-archive/n3/manifest-r1.json" with { type: "json" };
import type { FormalStudyLevel, FormalStudyQuestion } from "../src/domain/formal-study.ts";
import { Accounts } from "../src/server/accounts.ts";
import { openDatabase } from "../src/server/database.ts";
import { CourseStudyService } from "../src/server/formal-lesson-study.ts";
import { FormalStudySchedule } from "../src/server/formal-study-schedule.ts";
import { appendFormalStudyDeclaration, appendStudyAttempt, readLearnerEvents, readLearnerEvidence } from "../src/server/learner-events.ts";
import { studyDay } from "../src/server/learning-activity.ts";

function question(level: FormalStudyLevel, item: string, seconds: number,
  dimension: FormalStudyQuestion["dimension"] = "读音"): FormalStudyQuestion {
  return { id: `${level}-${item}`, cardId: item, item, dimension, level, kind: "reading", contentVersion: `${level}-r1`,
    prompt: "確認の読み方は？", accepted: ["かくにん"], feedback: "確認", answerMode: "kana", estimatedSeconds: seconds };
}

function dailyLearner(database: ReturnType<typeof openDatabase>) {
  const accounts = new Accounts(database);
  const user = accounts.register({ inviteCode: accounts.createInvite(), username: "fixed-daily", password: "test-password" }).userId;
  accounts.saveProfile(user, { goals: [], minutes: 10, domains: [], startingLevel: "N3", supplementalLevels: ["N4", "N5"] });
  return user;
}

function guidedCandidate(item: string, dimension: FormalStudyQuestion["dimension"] = "读音") {
  return { question: question("N3", item, 30, dimension), introduced: true,
    card: { id: item, kind: "vocabulary" as const, title: item, explanation: "确认", examples: [], prerequisites: [] } };
}

test("同一批待抽查词和同词其他维度不再滚动追加，完成状态跨刷新保留，加练只开一次", () => {
  using database = openDatabase(":memory:");
  const user = dailyLearner(database);
  const now = new Date("2026-12-19T10:50:00Z");
  const items = ["a", "b", "c", "d"].flatMap((item) => [guidedCandidate(item), guidedCandidate(item, "知义")]);
  for (const { question: q } of items) {
    appendStudyAttempt(database, "n3-study", { userId: user, attemptId: q.item + q.dimension,
      day: "2026-12-17", sessionId: "prior", reviewDue: true, submission: { kind: "typed", value: "かくにん" },
      evidence: { user, ts: "2026-12-17T01:00:00Z", item: q.item, dim: q.dimension, outcome: "pass",
        evidence: "weak", context: "grouped-review", modality: "typed" } });
  }
  function open() {
    const service = new CourseStudyService(database, "review", undefined, { clock: () => now });
    service.useSchedule(new FormalStudySchedule(database, () => items));
    return service;
  }
  const first = open().view(user);
  assert.equal(first.due, 2);
  assert.equal(first.reviewCompletedToday, undefined);
  assert.equal(database.prepare("SELECT count(*) n FROM formal_study_daily_plans").get()?.n, 0);
  let state = open().review(user);
  for (let i = 0; i < first.due; i++) {
    const { id, step } = state.session!;
    assert.equal(step.kind, "question");
    const request = { sessionId: id, stepId: step.id };
    open().answer(user, { ...request, answer: "かくにん", attemptId: String(i), elapsedMs: 500 });
    assert.equal(open().view(user).reviewCompletedToday, undefined);
    state = open().next(user, request);
  }
  assert.equal(state.due, 0);
  assert.equal(state.outstandingDue, 6);
  assert.equal(state.reviewCompletedToday, true);
  assert.deepEqual(open().view(user), state);
  assert.throws(() => open().review(user), /没有到期/u);
  assert.equal(state.extraReviewAvailable, true);
  let extra = open().review(user, true);
  assert.equal(extra.session?.mode, "review");
  while (extra.session) {
    const { id, step } = extra.session;
    const request = { sessionId: id, stepId: step.id };
    if (step.kind === "question") open().answer(user, { ...request, answer: "かくにん", attemptId: step.id, elapsedMs: 500 });
    extra = open().next(user, request);
  }
  assert.equal(extra.reviewCompletedToday, true);
  assert.equal(extra.due, 0);
  assert.equal(new FormalStudySchedule(database, () => items).preview(user, now).extraAvailable, undefined);
  assert.throws(() => open().review(user, true), /没有到期/u);
});

test("旧版当日已预留的复习按原断点完成，不再给旧计划追加一轮", () => {
  using database = openDatabase(":memory:");
  const user = dailyLearner(database);
  const now = new Date("2026-12-19T10:50:00Z");
  const items = [question("N3", "old", 30)];
  const open = () => {
    const service = new CourseStudyService(database, "review", undefined, { clock: () => now });
    service.useSchedule(new FormalStudySchedule(database, () => items.map((question) => ({ question, introduced: true }))));
    return service;
  };
  const session = open().review(user).session!;
  database.exec("UPDATE formal_study_daily_plans SET plan=json_remove(plan,'$.regularPlan','$.regularStarted')");
  items.push(question("N3", "late", 30));
  assert.deepEqual(open().view(user).session, session);
  const request = { sessionId: session.id, stepId: session.step.id };
  open().answer(user, { ...request, answer: "かくにん", attemptId: "legacy", elapsedMs: 500 });
  const finished = open().next(user, request);
  assert.equal(finished.due, 0);
  assert.equal(finished.reviewCompletedToday, true);
  assert.equal(finished.extraReviewAvailable, true);
});

test("跨日复习续做时保留今天其他已排项目，不在答完后重新生成抽查", () => {
  using database = openDatabase(":memory:");
  const user = dailyLearner(database);
  let now = new Date("2026-12-19T15:59:00Z");
  const items = [question("N3", "old", 30)];
  const service = new CourseStudyService(database, "review", undefined, { clock: () => now });
  const schedule = new FormalStudySchedule(database, () => items.map((question) => ({ question, introduced: true })));
  service.useSchedule(schedule);
  const session = service.review(user).session!;
  now = new Date("2026-12-19T16:01:00Z");
  items.push(question("N3", "morning", 30));
  const request = { sessionId: session.id, stepId: session.step.id };
  service.answer(user, { ...request, answer: "かくにん", attemptId: "carried", elapsedMs: 500 });
  items.push(question("N3", "late", 30));
  const after = service.next(user, request);
  assert.equal(after.due, 1);
  assert.equal(after.reviewCompletedToday, undefined);
  assert.deepEqual(schedule.takeReview(user, now).map((q) => q.item), ["morning"]);
});

test("单级入口取走自己的题后其余级别保持原范围，稍后到期不追加，跨北京时间午夜重新排课", () => {
  using database = openDatabase(":memory:");
  const user = dailyLearner(database);
  const now = new Date("2026-12-19T15:30:00Z");
  const items = [question("N5", "first", 30), question("N3", "second", 30)];
  const schedule = () => new FormalStudySchedule(database, () => items.map((question) => ({ question, introduced: true })));
  assert.equal(schedule().takeReview(user, now, "N5").length, 1);
  items.unshift(question("N3", "later", 30));
  assert.deepEqual(schedule().takeReview(user, now).map((q) => q.item), ["second"]);
  assert.equal(schedule().preview(user, new Date("2026-12-19T15:59:59Z")).available, 0);
  assert.equal(schedule().preview(user, new Date("2026-12-19T16:00:00Z")).available, 3);
});

test("先开新课时保留原有复习清单，同日新学的能力十分钟后不变成常规复习或加练", () => {
  using database = openDatabase(":memory:");
  const user = dailyLearner(database);
  const now = new Date("2026-12-19T02:00:00Z");
  const items = [guidedCandidate("old")];
  const schedule = new FormalStudySchedule(database, () => items);
  schedule.reserveNew(user, now, 60);
  items.push(guidedCandidate("fresh"));
  appendStudyAttempt(database, "n3-study", { userId: user, attemptId: "new", day: studyDay(now), sessionId: "new",
    reviewDue: false, submission: { kind: "typed", value: "かくにん" },
    evidence: { user, ts: now.toISOString(), item: "fresh", dim: "读音", outcome: "pass",
      evidence: "strong", context: "n3-study:new", modality: "typed" } });
  const later = new Date(now.getTime() + 600_000);
  assert.deepEqual(schedule.takeReview(user, later).map((q) => q.item), ["old"]);
  assert.equal(schedule.preview(user, later).due, 0);
  assert.deepEqual(schedule.takeExtraReview(user, later), []);
  assert.equal(schedule.preview(user, new Date("2026-12-20T02:00:00Z")).available, 2);
});

test("各级复习和新学从同一每日计划取题，共享要求去重且超额题仍到期", () => {
  using database = openDatabase(":memory:");
  const accounts = new Accounts(database);
  const user = accounts.register({ inviteCode: accounts.createInvite(), username: "shared-test", password: "test-password" }).userId;
  database.prepare("INSERT INTO account_profiles (user_id,goals,minutes,domains) VALUES (?,?,?,?)").run(user, "[]", 10, "[]");
  const n5 = question("N5", "shared", 120);
  const n4 = question("N4", "shared", 150);
  const n4Advanced = question("N4", "req.shared.formal-reading", 150);
  const n3 = Array.from({ length: 3 }, (_, i) => question("N3", `other-${i}`, 150));
  const scheduler = () => new FormalStudySchedule(database, () => [n5, n4, n4Advanced, ...n3]
    .map((question) => ({ question, introduced: true })));
  const now = new Date("2026-12-05T07:00:00Z");
  assert.deepEqual(scheduler().preview(user, now), { due: 5, available: 4, newSeconds: 30 });
  assert.deepEqual(scheduler().takeReview(user, now, "N5").map(({ item }) => item), ["shared"]);
  assert.deepEqual(scheduler().takeReview(user, now, "N4").map(({ item }) => item), ["req.shared.formal-reading"]);
  assert.deepEqual(scheduler().takeReview(user, now).map(({ item }) => item), ["other-0", "other-1"]);
  assert.deepEqual(scheduler().takeReview(user, now), []);
  assert.deepEqual(scheduler().preview(user, now), { due: 1, available: 0, newSeconds: 30, extraAvailable: true });
  scheduler().reserveNew(user, now, 30);
  assert.equal(scheduler().preview(user, now).newSeconds, 0);
  assert.equal(scheduler().preview(user, new Date("2026-12-06T07:00:00Z")).available, 4);
});

test("已学起点课程的同一能力复习优先使用本级题，保留独立到期的低级题", () => {
  using database = openDatabase(":memory:");
  const accounts = new Accounts(database);
  const user = accounts.register({ inviteCode: accounts.createInvite(), username: "direct-n2-review",
    password: "test-password" }).userId;
  accounts.saveProfile(user, { goals: [], minutes: 5, domains: [], startingLevel: "N2", supplementalLevels: ["N5", "N4"] });
  appendFormalStudyDeclaration(database, { userId: user, item: "check", level: "N2", occurredAt: "2026-01-31T04:00:00Z" });

  const now = new Date("2026-12-05T07:00:00Z");
  const schedule = new FormalStudySchedule(database, () => [
    { question: question("N5", "shared", 1), introduced: false },
    { question: question("N5", "lower-only", 12), introduced: true },
    { question: question("N5", "only-seen-below", 12), introduced: true },
    { question: question("N4", "check", 12), introduced: true },
    { question: question("N2", "shared", 55), introduced: true },
    { question: question("N2", "only-seen-below", 55), introduced: false },
    { question: question("N2", "check", 55), introduced: true },
    { question: question("N1", "shared", 55), introduced: true },
  ]);
  assert.deepEqual(schedule.preview(user, now), { due: 4, available: 4, newSeconds: 166 });
  const selected = schedule.takeReview(user, now, "N2");
  assert.deepEqual(selected.map(({ id }) => id), ["N2-check", "N2-shared"]);
  assert.ok(selected[0].spotCheckFor);
  assert.deepEqual(schedule.takeReview(user, now).map(({ id }) => id), ["N5-lower-only", "N5-only-seen-below"]);
  assert.equal(schedule.preview(user, now).due, 0);
  accounts.saveProfile(user, { goals: [], minutes: 5, domains: [], supplementalLevels: [] });
  assert.equal(schedule.preview(user, now, "N5").due, 0);
  assert.equal(schedule.preview(user, now).newSeconds, 190);
});

test("显式加练使用同一候选和去重记录，每天最多安排一组五分钟", () => {
  using database = openDatabase(":memory:");
  const accounts = new Accounts(database);
  const user = accounts.register({ inviteCode: accounts.createInvite(), username: "extra-test", password: "test-password" }).userId;
  database.prepare("INSERT INTO account_profiles (user_id,goals,minutes,domains) VALUES (?,?,?,?)").run(user, "[]", 10, "[]");
  const schedule = new FormalStudySchedule(database, () => Array.from({ length: 12 }, (_, index) =>
    ({ question: question("N3", `w.${index}`, 120), introduced: true })));
  const now = new Date("2026-12-05T07:00:00Z");
  assert.deepEqual(schedule.takeExtraReview(user, now), []);
  assert.equal(schedule.takeReview(user, now).length, 5);
  assert.equal(schedule.preview(user, now).extraAvailable, true);
  assert.equal(schedule.takeExtraReview(user, now).length, 2);
  assert.deepEqual(schedule.takeExtraReview(user, now), []);
  assert.deepEqual(schedule.preview(user, now), { due: 5, available: 0, newSeconds: 0 });
});

test("正式知义证据沿用通用事件和到期规则", async (context) => {
  using database = openDatabase(":memory:");
  const user = "meaning-evidence";
  const now = new Date("2026-12-05T07:00:00Z");
  const item = "w.n3.c18796bfd9";
  const questionId = "n3-c18796bfd9-01";
  const evidence = { user, ts: now.toISOString(), item, dim: "知义", outcome: "pass", evidence: "strong", modality: "typed",
    context: `n3-study:${questionId}` } as const;
  appendStudyAttempt(database, "n3-study", {
    userId: user, attemptId: "period-answer", day: studyDay(now), sessionId: "historical-session",
    contentVersion: r1.version, reviewDue: false, submission: { kind: "choice", value: "有起止范围的一段时间" }, evidence,
  });

  await context.test("通用入口保留带课程来源的证据和原始事件", () => {
    assert.deepEqual(readLearnerEvidence(database, user), [evidence]);
    assert.deepEqual(readLearnerEvidence(database, user, item), [evidence]);
    const [record] = readLearnerEvents(database, user);
    assert.ok(record.kind === "attempt");
    assert.equal(record.contentVersion, r1.version);
    assert.equal(record.submission?.value, "有起止范围的一段时间");
  });

  await context.test("排程使用同一证据决定何时复习当前题", () => {
    const current: FormalStudyQuestion = {
      ...question("N3", item, 30, "知义"), id: questionId, contentVersion: "current-version",
      kind: "choice", prompt: "もうしこみの【きかん】はらいげつからです。\n【きかん】是什么意思？",
      accepted: ["有起止范围的一段时间"], answerMode: "exact",
    };
    const schedule = new FormalStudySchedule(database, () => [{ question: current, introduced: true }]);
    assert.equal(schedule.preview(user, now, "N3").due, 0);
    assert.deepEqual(schedule.takeReview(user, new Date("2026-12-06T07:00:00Z"), "N3").map(({ id }) => id), [questionId]);
  });
});

test("跨级复习中的 N5 产出题只在可重试时提示再试", () => {
  for (const correct of [true, false]) {
    using database = openDatabase(":memory:");
    const accounts = new Accounts(database);
    const user = accounts.register({ inviteCode: accounts.createInvite(), username: "target-review", password: "test-password" }).userId;
    const item: FormalStudyQuestion = { ...question("N5", "year", 12, "产出"), kind: "text", answerMode: "japanese",
      prompt: "刚过去的一年", accepted: ["去年"], feedback: "再试一次。" };
    const service = new CourseStudyService(database, "review");
    service.useSchedule(new FormalStudySchedule(database, () => [{ question: item, introduced: true,
      card: { id: item.cardId, kind: "vocabulary", title: "去年", reading: "きょねん", explanation: "", examples: [], prerequisites: [] } }]));
    const { id, step: initial } = service.review(user).session!;
    const step = initial.kind === "card" ? service.next(user, { sessionId: id, stepId: initial.id }).session!.step : initial;
    assert.ok(step.kind === "question" && step.question.targetExpression);
    assert.equal(step.question.consonantHint, "kynn");
    const request = { sessionId: id, stepId: step.id };
    const result = service.answer(user, { ...request, attemptId: "a", answer: correct ? "去年" : "昨年", elapsedMs: 500 });
    const final = (correct ? result : service.reveal(user, request)).session!.step;
    assert.ok(final.kind === "question" && final.feedback);
    assert.equal(final.feedback.correct, correct);
    assert.doesNotMatch(final.feedback.message, /再试一次/u);
  }
});

test("独立复习中完整读音按单字目标判分，揭晓仍只给单字", () => {
  for (const input of ["hiku", "ひいた"]) {
    using database = openDatabase(":memory:");
    const accounts = new Accounts(database);
    const user = accounts.register({ inviteCode: accounts.createInvite(), username: "reading-test", password: "test-password" }).userId;
    const item: FormalStudyQuestion = { ...question("N5", "kr.弾.ひ", 12), prompt: "「ピアノを弾く」中的「弾」怎么读？",
      accepted: ["ひ"], wholeReading: "ひく", feedback: "再试一次。" };
    const service = new CourseStudyService(database, "review");
    service.useSchedule(new FormalStudySchedule(database, () => [{ question: item, introduced: true }]));
    const { id, step } = service.review(user).session!;
    assert.doesNotMatch(JSON.stringify(step), /ひく/u);
    const request = { sessionId: id, stepId: step.id };
    const result = service.answer(user, { ...request, attemptId: "a", answer: input, elapsedMs: 500 }).session!.step;
    assert.ok(result.kind === "question");
    assert.equal(result.feedback?.correct, input === "hiku");
    if (input === "hiku") assert.match(result.feedback?.message ?? "", /「ひ」.*「ひく」/u);
    if (input === "ひいた") {
      const shown = service.reveal(user, request).session!.step;
      assert.ok(shown.kind === "question");
      assert.deepEqual(shown.feedback?.accepted, ["ひ"]);
    }
  }
});

test("跨级复习只在提交且需要消歧时提示明确拼法，原始答案优先", () => {
  for (const answer of ["manichi", "mannichi", "man’ichi", "まにち", "maniti"]) {
    using database = openDatabase(":memory:");
    const accounts = new Accounts(database);
    const user = accounts.register({ inviteCode: accounts.createInvite(), username: "nasal-test", password: "test-password" }).userId;
    const item = answer === "maniti"
      ? { ...question("N3", "w.n3.abbd37156d", 12), prompt: "「万一」的假名读音是什么？", accepted: ["まんいち"], feedback: "可读作「まんいち」。" }
      : { ...question("N5", "w.万一", 12), prompt: "读音", accepted: ["まんいち"], feedback: "再试一次。" };
    const service = new CourseStudyService(database, "review");
    service.useSchedule(new FormalStudySchedule(database, () => [{ question: item, introduced: true }]));
    const { id, step } = service.review(user).session!;
    assert.doesNotMatch(JSON.stringify(step), /まんいち|man'ichi/u);
    const result = service.answer(user, { sessionId: id, stepId: step.id, attemptId: "a", answer, elapsedMs: 500 }).session!.step;
    assert.ok(result.kind === "question");
    assert.equal(result.feedback?.correct, answer !== "まにち");
    const message = result.feedback?.message ?? "";
    if (["maniti", "manichi", "mannichi"].includes(answer)) {
      assert.match(message, /^本题按「まんいち」判对。原预览的假名与本题读音不符。/u);
      assert.doesNotMatch(message, /まにち|まんにち|也算对|答对了/u);
      assert.deepEqual(service.view(user).session!.step, result);
    } else assert.doesNotMatch(message, /原预览/u);
    if (answer === "maniti") {
      assert.equal(message.match(/まんいち/gu)?.length, 1);
      assert.match(message, /man'iti/u);
    } else if (answer === "manichi" || answer === "mannichi") {
      assert.match(message, /まんいち.*man'ichi/u);
      assert.doesNotMatch(message, /再试/u);
    } else assert.doesNotMatch(message, /man'ichi/u);
  }
});
