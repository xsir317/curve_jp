import assert from "node:assert/strict";
import { test } from "node:test";
import type { N5StudyUnit } from "../src/content/n5-study-curriculum.ts";
import { loadContent } from "../src/content/load.ts";
import type { N5StudyState } from "../src/domain/n5-study.ts";
import { Accounts } from "../src/server/accounts.ts";
import { openDatabase } from "../src/server/database.ts";
import { appendN5StudyAttempt, appendStarterEvidenceEvent, readLearnerEvents } from "../src/server/learner-events.ts";
import { N5StudyError, N5StudyService } from "../src/server/n5-study.ts";

function unit(id: string, prerequisites: string[] = [], requiresKatakana = false): N5StudyUnit {
  return { id, type: "word", title: "温かい", explanation: "温热的", examples: [], prerequisites, requiresKatakana,
    questions: [{ kind: "input", dimension: "读音", prompt: "温かいお茶", answerMode: "kana", accepted: ["あたたかい"] }] };
}

function fixture(units: N5StudyUnit[]) {
  const db = openDatabase(":memory:");
  let now = new Date("2026-12-03T03:00:00Z");
  let katakana = false;
  const course = () => new N5StudyService(db, loadContent(), { units, resources: [] }, {
    clock: () => now, eligible: (user) => user === "learner", katakanaPassed: () => katakana,
  });
  return { db, course, nextDay: () => { now = new Date(now.getTime() + 86_400_000); },
    passKatakana: () => { katakana = true; } };
}

test("N5 新词先连续教学，再在同组穿插作答，刷新恢复已经保存的题序", (context) => {
  const words = ["詞一", "詞二", "詞三", "詞四", "詞五"].map((title, index) => ({
    ...unit("word.group." + index), title,
    questions: [{ ...unit("example").questions[0], prompt: title + "の読み" }],
  }));
  const { db, course } = fixture(words);
  context.after(() => db.close());
  const study = course();
  let state = study.start("learner");
  for (const [index, word] of words.entries()) {
    const { id, step } = state.session!;
    assert.equal(step.kind, "learn");
    assert.equal(step.title, word.title);
    assert.equal(step.startsPractice, index === words.length - 1 ? true : undefined);
    state = study.next("learner", { sessionId: id, stepId: step.id });
  }

  const reopened = course();
  assert.deepEqual(reopened.start("learner"), state);
  const seen = [];
  while (state.session) {
    const { id, step } = state.session;
    assert.equal(step.kind, "practice");
    assert.ok(step.question);
    assert.equal(step.question.consonantHint, undefined);
    seen.push(step.question.prompt);
    reopened.answer("learner", {
      sessionId: id, questionId: step.question.id, attemptId: step.id, elapsedMs: 20, answer: "あたたかい",
    });
    state = reopened.next("learner", { sessionId: id, stepId: step.id });
  }
  assert.deepEqual(seen.toSorted(), words.map(({ questions }) => questions[0].prompt).toSorted());
  assert.notEqual(seen[0], words[4].questions[0].prompt, "首题避开教学刚结束的词");
  assert.notDeepEqual(seen, words.map(({ questions }) => questions[0].prompt));
  assert.equal(state.progress?.covered, 5);
});

test("N5 到期复习先回顾一组再交叉作答，这次答对记录为弱证据", (context) => {
  const words = ["甲", "乙", "丙"].map((title, index) => ({
    ...unit("word.review." + index), title,
    questions: [{ ...unit("example").questions[0], prompt: title + "の読み" }],
  }));
  const { db, course } = fixture(words);
  context.after(() => db.close());
  for (const word of words) {
    const ts = "2026-11-03T03:00:00.000Z";
    appendN5StudyAttempt(db, {
      userId: "learner", attemptId: word.id, day: ts.slice(0, 10), sessionId: "previous", reviewDue: false,
      evidence: { user: "learner", ts, item: word.id, dim: "读音", outcome: "fail", evidence: "strong", modality: "typed" },
      submission: { kind: "typed", value: "わかりません" },
    });
  }
  const study = course();
  let state = study.start("learner");
  for (const word of words) {
    const { id, step } = state.session!;
    assert.equal(step.reviewPreview, true);
    assert.equal(step.title, word.title);
    assert.equal(step.canDeclareMastered, undefined);
    assert.equal(step.question, undefined);
    state = study.next("learner", { sessionId: id, stepId: step.id });
  }
  assert.deepEqual(course().view("learner"), state);
  while (state.session) {
    const { id, step } = state.session;
    assert.equal(step.kind, "review");
    assert.ok(step.question);
    study.answer("learner", {
      sessionId: id, questionId: step.question.id, attemptId: step.id, elapsedMs: 20, answer: "あたたかい",
    });
    state = study.next("learner", { sessionId: id, stepId: step.id });
  }
  assert.deepEqual(readLearnerEvents(db, "learner").flatMap((event) =>
    event.kind === "attempt" && event.sessionId !== "previous" ? [[event.correct, event.strength]] : []),
  [[true, "weak"], [true, "weak"], [true, "weak"]]);
  assert.equal(readLearnerEvents(db, "learner").some((event) => event.kind === "study_card_encountered"), false);
});

test("常规练习跨刷新保存进度，同一次错答重试不冒充独立掌握", () => {
  const { db, course, nextDay } = fixture([unit("w.温かい.1")]);
  try {
    const s = course();
    assert.equal(s.view("another").phase, "locked");
    assert.throws(() => s.start("another"), N5StudyError);
    const plan = s.start("learner").session!;
    assert.equal(plan.step.kind, "learn");
    const exercise = s.next("learner", { sessionId: plan.id, stepId: plan.step.id }).session!.step;
    assert.equal(exercise.kind, "practice");
    assert.ok(!JSON.stringify(exercise).includes("あたたかい"));
    assert.throws(() => s.next("learner", { sessionId: plan.id, stepId: exercise.id }), N5StudyError);
    const input = { sessionId: plan.id, questionId: exercise.question!.id, elapsedMs: 340 };
    const incorrect = { ...input, attemptId: "first", answer: "つめたい" };
    assert.equal(s.answer("learner", incorrect).session?.step.feedback?.correct, false);
    assert.equal(course().view("learner").session?.step.id, exercise.id);
    s.answer("learner", incorrect);
    assert.equal(s.answer("learner", { ...input, attemptId: "second", answer: "atatakai" }).session?.step.feedback?.correct, true);
    assert.equal(s.next("learner", { sessionId: plan.id, stepId: exercise.id }).phase, "done");
    assert.deepEqual(readLearnerEvents(db, "learner").flatMap((event) =>
      event.kind === "attempt" ? [[event.correct, event.strength, event.responseMs]] : []), [
      [false, "strong", 340], [true, "weak", 340],
    ]);
    nextDay();
    const preview = course().start("learner").session!;
    assert.equal(preview.step.reviewPreview, true);
    const review = s.next("learner", { sessionId: preview.id, stepId: preview.step.id }).session!;
    assert.equal(review.step.kind, "review");
    s.answer("learner", { sessionId: review.id, questionId: review.step.question!.id, attemptId: "review", answer: "あたたかい", elapsedMs: 800 });
    const reviewed = s.next("learner", { sessionId: review.id, stepId: review.step.id });
    assert.equal(reviewed.progress?.covered, 0);
    nextDay();
    const independent = course().start("learner").session!;
    assert.equal(independent.step.kind, "review");
    s.answer("learner", { sessionId: independent.id, questionId: independent.step.question!.id, attemptId: "later-check", answer: "あたたかい", elapsedMs: 800 });
    const state = s.next("learner", { sessionId: independent.id, stepId: independent.step.id });
    assert.equal(state.progress?.covered, 1);
    assert.equal(state.progress?.mastered, 1);
  } finally {
    db.close();
  }
});

test("片假名和知识点先修达成前，后续内容不会进日课", () => {
  const { db, course, nextDay, passKatakana } = fixture([
    unit("word.second", ["word.first"], true), unit("word.first"),
  ]);
  try {
    const s = course();
    const first = s.start("learner").session!;
    assert.equal(first.total, 2);
    const step = s.next("learner", { sessionId: first.id, stepId: first.step.id }).session!.step;
    s.answer("learner", { sessionId: first.id, questionId: step.question!.id, attemptId: "first", answer: "あたたかい", elapsedMs: 10 });
    s.next("learner", { sessionId: first.id, stepId: step.id });
    assert.equal(s.start("learner").phase, "done");
    passKatakana();
    nextDay();
    const secondDay = s.start("learner").session!;
    assert.equal(secondDay.step.reviewPreview, true);
    assert.equal(secondDay.total, 4);
  } finally {
    db.close();
  }
});

test("自选 N5 或 N4 可直接开始正式 N5，仍按课程知识点先修排课", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  const accounts = new Accounts(database);
  const rootUnit = { ...unit("word.foundation", ["k.ア"], true), title: "アプリ" };
  const dependent = { ...unit("word.later", ["word.foundation", "k.ア"], true), title: "后来" };
  const service = new N5StudyService(database, loadContent(), { units: [dependent, rootUnit], resources: [] });
  const register = (startingLevel: "beginner" | "N5" | "N4") => {
    const { userId } = accounts.register({ username: `start-${startingLevel}`, password: "test-password", inviteCode: accounts.createInvite() });
    accounts.saveProfile(userId, { goals: ["jlpt"], minutes: 20, domains: [], startingLevel,
      ...(startingLevel === "N4" && { supplementalLevels: ["N5"] }) });
    return userId;
  };
  assert.equal(service.view(register("beginner")).phase, "locked");
  for (const level of ["N5", "N4"] as const) {
    const userId = register(level);
    const readiness = service.view(userId);
    assert.equal(readiness.phase, "ready");
    assert.equal(readiness.katakanaPending, false);
    assert.equal(readiness.progress?.covered, 0);
    assert.equal(service.hasCompletedCurriculum(userId), false);
    const lesson = service.start(userId).session!;
    assert.equal(lesson.step.title, rootUnit.title);
    assert.equal(lesson.total, 2);
    assert.deepEqual(readLearnerEvents(database, userId), []);
  }
});

test("N5 正式日课完成使用历次独立正确作答和已接受的掌握声明", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  const accounts = new Accounts(database);
  const { userId } = accounts.register({ username: "graduate", password: "graduate-password", inviteCode: accounts.createInvite() });
  const reading = unit("w.温かい.1", [], true);
  reading.questions.push({ ...reading.questions[0], dimension: "听辨" });
  const declared = unit("w.ある.1");
  let core = false;
  let katakana = false;
  let now = new Date("2026-12-03T04:00:00Z");
  const course = () => new N5StudyService(database, loadContent(), { units: [reading, declared], resources: [] }, {
    clock: () => now, eligible: () => core, katakanaPassed: () => katakana,
  });
  const study = course();
  function answer(user: string, dim: "读音" | "听辨", outcome: "pass" | "fail", evidence: "strong" | "weak") {
    appendN5StudyAttempt(database, { userId: user, attemptId: `${user}-${dim}-${outcome}-${evidence}`,
      day: now.toISOString().slice(0, 10), sessionId: "curriculum", reviewDue: outcome === "fail",
      evidence: { user, ts: now.toISOString(), item: reading.id, dim, outcome, evidence, modality: "typed" },
      submission: { kind: "typed", value: "あたたかい" } });
  }

  appendStarterEvidenceEvent(database, "declared", { user: userId, item: declared.id, kind: "declare_mastered", ts: now.toISOString() });
  assert.equal(study.hasCompletedCurriculum(userId), false);
  accounts.saveProfile(userId, { minutes: 20, goals: ["jlpt"], domains: [] });
  answer(userId, "读音", "pass", "strong");
  answer(userId, "听辨", "pass", "weak");
  answer("other", "听辨", "pass", "strong");
  assert.equal(study.hasCompletedCurriculum(userId), false);
  core = true;
  assert.equal(study.hasCompletedCurriculum(userId), false);
  katakana = true;
  assert.equal(study.hasCompletedCurriculum(userId), false);
  assert.equal(study.view(userId).progress?.covered, 1);
  answer(userId, "听辨", "pass", "strong");
  assert.equal(study.hasCompletedCurriculum(userId), true);
  assert.equal(study.view(userId).progress?.covered, 2);

  now = new Date("2027-01-03T04:00:00Z");
  answer(userId, "读音", "fail", "strong");
  appendStarterEvidenceEvent(database, "returned-to-review", { user: userId, item: declared.id, dim: "听辨",
    outcome: "hint", evidence: "strong", modality: "typed", ts: now.toISOString() });
  const reopened = course();
  assert.equal(reopened.hasCompletedCurriculum(userId), true);
  assert.equal(reopened.view(userId).progress?.covered, 2);
  assert.equal(reopened.view(userId).progress?.mastered, 0);
  assert.equal(reopened.start(userId).session?.step.reviewPreview, true);
  assert.equal(reopened.hasCompletedCurriculum(userId), true, "复习中的日课断点不影响 N5 已完成");
});

test("缺少正式日课目录时，空覆盖不能作为 N5 完成", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  const service = new N5StudyService(database, loadContent(), { units: [], resources: [] }, {
    eligible: () => true, katakanaPassed: () => true,
  });
  assert.equal(service.hasCompletedCurriculum("learner"), false);
});

test("正式 N5 结业后调回假名起点，重新打开仍保留已取得的进阶资格", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  const accounts = new Accounts(database);
  const { userId } = accounts.register({ username: "direct-n5", password: "graduate-password", inviteCode: accounts.createInvite() });
  const profile = { goals: ["jlpt"], domains: [], minutes: 20 };
  const course = () => new N5StudyService(database, loadContent(), { units: [unit("w.温かい.1", [], true)], resources: [] });
  accounts.saveProfile(userId, { ...profile, startingLevel: "N5" });
  const service = course();
  const plan = service.start(userId).session!;
  const step = service.next(userId, { sessionId: plan.id, stepId: plan.step.id }).session!.step;
  service.answer(userId, { sessionId: plan.id, questionId: step.question!.id, attemptId: "first", answer: "あたたかい", elapsedMs: 30 });
  assert.equal(service.next(userId, { sessionId: plan.id, stepId: step.id }).phase, "done");
  assert.equal(service.hasCompletedCurriculum(userId), true);
  accounts.saveProfile(userId, { ...profile, changeStartingLevel: "beginner" });
  assert.equal(course().hasCompletedCurriculum(userId), true);
});

test("N5 日课录音跟随当前和已展示步骤，参考例句跟随资料的知识点前置", (context) => {
  const db = openDatabase(":memory:");
  context.after(() => db.close());
  const user = "audio-learner";
  const word = unit("w.温かい.1");
  const wordAudio = `audio/n5review/${"b".repeat(64)}.mp3`;
  const referenceAudio = "audio/n5/s.n5.w.001.mp3";
  const example = { text: "温かいお茶", reading: "あたたかいおちゃ", translation: "温热的茶" };
  const service = new N5StudyService(db, loadContent(), {
    units: [{ ...word, audio: wordAudio }],
    resources: [{ id: "reference", type: "concept", title: "参考说明", body: "参考正文", checks: [],
      prerequisites: [word.id], minimumPrerequisites: 1, examples: [{ ...example, audio: referenceAudio }] }],
  }, { eligible: (candidate) => candidate === user });
  assert.equal(service.canPlayCourseAudio(user, wordAudio), false);
  assert.equal(service.canPlayCourseAudio(user, referenceAudio), false);

  const started = service.start(user).session!;
  assert.equal(started.step.audio, wordAudio);
  assert.equal(service.canPlayCourseAudio(user, wordAudio), true);
  assert.equal(service.canPlayCourseAudio("another-learner", wordAudio), false);
  const practice = service.next(user, { sessionId: started.id, stepId: started.step.id }).session!;
  assert.equal(service.canPlayCourseAudio(user, wordAudio), true);
  assert.equal(service.canPlayCourseAudio(user, referenceAudio), false);
  service.answer(user, { sessionId: practice.id, questionId: practice.step.question!.id, attemptId: "first", answer: "あたたかい", elapsedMs: 800 });
  const done = service.next(user, { sessionId: practice.id, stepId: practice.step.id });
  assert.equal(done.resources?.[0]?.examples?.[0]?.audio, referenceAudio);
  assert.equal(service.canPlayCourseAudio(user, referenceAudio), true);
});

test("N5 日课每天最多安排 40 个新知识点，复习、跨日续做和原日课断点照常", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  const accounts = new Accounts(database);
  const { userId } = accounts.register({ username: "daily-learner", password: "daily-learner-password", inviteCode: accounts.createInvite() });
  const units = Array.from({ length: 45 }, (_, index) => unit(`new-topic.${index + 1}`));
  const catalog = loadContent();
  let now = new Date("2026-12-02T04:00:00Z");
  const course = () => new N5StudyService(database, catalog, { units, resources: [] }, {
    clock: () => now, eligible: (user) => user === userId,
  });
  function finishDay(service: N5StudyService, state: N5StudyState) {
    const steps = { learn: 0, practice: 0, review: 0, reviewPreview: 0 };
    while (state.session) {
      const { id, step } = state.session;
      steps[step.reviewPreview ? "reviewPreview" : step.kind]++;
      if (step.question) service.answer(userId, {
        sessionId: id, questionId: step.question.id, attemptId: step.id, answer: "あたたかい", elapsedMs: 600,
      });
      state = service.next(userId, { sessionId: id, stepId: step.id });
    }
    return { state, steps };
  }

  accounts.saveProfile(userId, { minutes: 4, goals: ["jlpt"], domains: [] });
  const first = course();
  assert.deepEqual(finishDay(first, first.start(userId)).steps, { learn: 2, practice: 2, review: 0, reviewPreview: 0 });

  accounts.saveProfile(userId, { minutes: 1440, goals: ["jlpt"], domains: [] });
  now = new Date("2026-12-04T15:59:59Z");
  const second = course();
  const started = second.start(userId);
  assert.equal(started.session?.total, 84);
  assert.equal(started.session?.step.reviewPreview, true);
  assert.equal(started.budgetMinutes, 1440);
  assert.equal(started.day, "2026-12-04");

  now = new Date("2026-12-04T16:00:00Z");
  const reopened = course();
  const continued = reopened.start(userId);
  assert.equal(continued.session?.id, started.session?.id);
  assert.equal(continued.session?.step.id, started.session?.step.id);
  const finished = finishDay(reopened, continued);
  assert.deepEqual(finished.steps, { learn: 40, practice: 40, review: 2, reviewPreview: 2 });
  assert.equal(finished.state.progress?.covered, 42);
  assert.equal(finished.state.day, "2026-12-05");
  assert.equal(course().start(userId).phase, "done");

  now = new Date("2026-12-05T16:00:00Z");
  const third = course();
  assert.equal(finishDay(third, third.start(userId)).steps.learn, 3);
});

test("查看参考答案只在本人答错后开放，不增加掌握证据", () => {
  const { db, course } = fixture([unit("w.温かい.1")]);
  try {
    const s = course();
    const plan = s.start("learner").session!;
    const step = s.next("learner", { sessionId: plan.id, stepId: plan.step.id }).session!.step;
    const location = { sessionId: plan.id, stepId: step.id };
    assert.throws(() => s.reveal("learner", location), N5StudyError);
    const answer = { sessionId: plan.id, questionId: step.id, attemptId: "wrong", answer: "つめたい", elapsedMs: 650 };
    s.answer("learner", answer);
    assert.throws(() => s.reveal("another", location), N5StudyError);
    assert.equal(s.reveal("learner", location).session?.step.feedback?.answer, "あたたかい");
    assert.equal(s.answer("learner", { ...answer, attemptId: "copied", answer: "あたたかい" }).session?.step.feedback?.correct, false);
    const completed = s.next("learner", location);
    assert.equal(completed.phase, "done");
    assert.equal(completed.progress?.covered, 0);
    assert.equal(readLearnerEvents(db, "learner").filter((event) => event.kind === "attempt").length, 1);
  } finally {
    db.close();
  }
});

test("N5 产出题在恢复时标记目标表达，不提前返回答案", (context) => {
  const word = unit("w.target");
  word.reading = "あたたかい";
  word.questions = [{ kind: "input", dimension: "产出", prompt: "温热的", answerMode: "japanese", accepted: ["温かい", "あたたかい"] }];
  const { db, course } = fixture([word]);
  context.after(() => db.close());
  const study = course();
  const { id, step } = study.start("learner").session!;
  study.next("learner", { sessionId: id, stepId: step.id });
  const question = course().start("learner").session!.step.question!;
  assert.equal(question.targetExpression, true);
  assert.equal(question.consonantHint, "attk");
  assert.doesNotMatch(JSON.stringify(question), /温かい|あたたかい/u);
  const result = study.answer("learner", { sessionId: id, questionId: question.id, attemptId: "hint", elapsedMs: 20, answer: "attk" });
  assert.equal(result.session?.step.feedback?.correct, false);
});

test("入接受完整假名和罗马字，拒绝活用、错读和多打的字，不提前泄露答案", () => {
  for (const input of ["はいる", "hairu", "はい"]) {
    const item: N5StudyUnit = { ...unit("kr.入.はい"), type: "kanji_reading", title: "入", reading: "はい",
      questions: [{ kind: "input", dimension: "读音", prompt: "「部屋に入る」中的「入」怎么读？",
        accepted: ["はい"], wholeReading: "はいる", answerMode: "kana" }] };
    const { db, course } = fixture([item]);
    try {
      const s = course();
      const { id, step } = s.start("learner").session!;
      const question = s.next("learner", { sessionId: id, stepId: step.id }).session!.step.question!;
      assert.doesNotMatch(JSON.stringify(question), /はいる/u);
      const answer = (value: string) => s.answer("learner", { sessionId: id, questionId: question.id, attemptId: value,
        answer: value, elapsedMs: 300 }).session!.step.feedback!;
      for (const wrong of ["いる", "はいります", "はいった", "はいるる", "へやにはいる"]) assert.equal(answer(wrong).correct, false);
      const feedback = answer(input);
      assert.equal(feedback.correct, true);
      assert.match(feedback.message, /「はい」.*「はいる」/u);
    } finally { db.close(); }
  }
});
