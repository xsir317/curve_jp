import assert from "node:assert/strict";
import { test } from "node:test";
import type { N4Course, N4Lesson } from "../src/domain/n4-study.ts";
import { openDatabase } from "../src/server/database.ts";
import { appendN5StudyAttempt, readLearnerEvidence, readLearnerEvents } from "../src/server/learner-events.ts";
import { N4StudyError, N4StudyService } from "../src/server/n4-study.ts";

const user = "learner";

function lesson(id: string, item: string): N4Lesson {
  const cardId = `card.${id}`;
  return {
    id, title: id,
    cards: [{ id: cardId, kind: "vocabulary", title: "明日", explanation: "正式场合也读作「あす」。",
      audio: `${id}.word`, examples: [{ text: "明日、出発します。", reading: "あす、しゅっぱつします。", meaning: "明天出发。", audio: `${id}.example` }] }],
    questions: [{ id: `q.${id}`, cardId, kind: "reading", item, dimension: "读音", prompt: "写出读法。",
      accepted: ["あす", "あした"], feedback: "这是两种读法。", audio: `${id}.question`,
      audioClips: [{ role: "A", audio: `${id}.clip-a` }, { role: "B", audio: `${id}.clip-b` }] }],
  };
}

function fixture(course?: N4Course) {
  const database = openDatabase(":memory:");
  const contents = course ?? { version: "r1", modules: [
    { id: "module1", title: "第一模块", lessons: [lesson("lesson1", "req.w.明日.1.formal-reading")] },
    { id: "module2", title: "第二模块", lessons: [lesson("lesson2", "w.開く.2")] },
  ] };
  let now = new Date("2026-12-04T03:00:00Z");
  const service = () => new N4StudyService(database, contents, { clock: () => now, eligible: (candidate) => candidate === user });
  return { database, service, nextDay: () => { now = new Date(now.getTime() + 86_400_000); } };
}

test("正式课本人可以在当前教学卡声明已掌握，重复请求沿用同一条事件", (context) => {
  const { database, service } = fixture();
  context.after(() => database.close());
  const study = service();
  const session = study.start(user, "lesson1").session!;
  const input = { sessionId: session.id, stepId: session.step.id };
  assert.throws(() => study.declareMastered("other", input), N4StudyError);
  const state = study.declareMastered(user, input);
  assert.equal(state.modules[0].lessons[0].status, "done");
  assert.deepEqual(study.declareMastered(user, input), state);
  assert.equal(readLearnerEvents(database, user).filter(({ kind }) => kind === "declare_mastered").length, 1);
});

test("长课按每日剩余时间分段，次日续同一课且保持断点", (context) => {
  const parts = [lesson("a", "w.1"), lesson("b", "w.2")];
  const long = { id: "long", title: "长课", cards: parts.flatMap(({ cards }) => cards),
    questions: parts.flatMap(({ questions }) => questions) };
  const { database, service, nextDay } = fixture({ version: "r1", modules: [{ id: "first", title: "课程", lessons: [long] }] });
  context.after(() => database.close());
  database.exec(`INSERT INTO account_users (id, username, username_key, password_salt, password_hash) VALUES ('learner','learner','learner','fixture','fixture');
    INSERT INTO account_profiles (user_id, goals, minutes, domains) VALUES ('learner','[]',1,'[]');`);
  const study = service();
  let session = study.start(user, "long").session!;
  const sessionId = session.id;
  assert.ok(session.step.kind === "card" && session.step.startsPractice);
  session = study.next(user, { sessionId, stepId: session.step.id }).session!;
  const answer = { sessionId, stepId: session.step.id, elapsedMs: 100, attemptId: "first", answer: "あす" };
  study.answer(user, answer);
  session = study.next(user, answer).session!;
  assert.equal(session.step.kind, "card");
  assert.equal(session.step.startsPractice, undefined);
  const paused = study.next(user, { sessionId, stepId: session.step.id });
  assert.equal(paused.session, undefined);
  assert.equal(paused.modules[0].lessons[0].status, "ready");
  assert.equal(paused.newStudy?.timeAvailable, false);
  assert.throws(() => study.start(user, "long"), N4StudyError);
  nextDay();
  const resumed = service().start(user, "long").session!;
  assert.equal(resumed.id, sessionId);
  assert.equal(resumed.cursor, 3);
  assert.equal(resumed.step.kind, "question");
});

test("卡片只在紧接练习时提示开始练习，简卡可以直接继续或完成", (context) => {
  const full = lesson("lesson1", "w.example");
  const simple = { ...full.cards[0], id: "card.simple" };
  const closing = { ...full.cards[0], id: "card.closing" };
  full.cards = [simple, ...full.cards, closing];
  const { database, service } = fixture({ version: "r1", modules: [{ id: "module", title: "课程", lessons: [full] }] });
  context.after(() => database.close());
  const study = service();
  const start = study.start(user, full.id).session!;
  assert.ok(start.step.kind === "card" && start.step.card.id === simple.id);
  assert.equal(start.step.startsPractice, undefined);
  const withQuestion = study.next(user, { sessionId: start.id, stepId: start.step.id }).session!;
  assert.ok(withQuestion.step.kind === "card" && withQuestion.step.startsPractice);
  assert.deepEqual(service().view(user).session, withQuestion);
  const { plan } = database.prepare("SELECT plan FROM formal_study_sessions WHERE id = ?").get(start.id)!;
  assert.doesNotMatch(String(plan), /startsPractice/u);

  const question = study.next(user, { sessionId: start.id, stepId: withQuestion.step.id }).session!;
  assert.equal(question.step.kind, "question");
  const position = { sessionId: start.id, stepId: question.step.id };
  study.answer(user, { ...position, answer: "あした", attemptId: "right", elapsedMs: 200 });
  const end = study.next(user, position).session!;
  assert.ok(end.step.kind === "card" && end.step.card.id === closing.id);
  assert.equal(end.step.startsPractice, undefined);
  assert.equal(study.next(user, { sessionId: start.id, stepId: end.step.id }).modules[0].lessons[0].status, "done");
});

test("N4 课程顺序、当前课程进度和题目反馈可跨刷新续学", (context) => {
  const { database, service } = fixture();
  context.after(() => database.close());
  const study = service();
  assert.deepEqual(study.view("other"), { phase: "locked", modules: [], due: 0 });
  assert.equal(study.view(user).modules[1]?.lessons[0]?.status, "locked");
  assert.throws(() => study.start(user, "lesson2"), N4StudyError);
  assert.throws(() => study.start("other", "lesson1"), N4StudyError);

  const start = study.start(user, "lesson1").session!;
  assert.equal(start.step.kind, "card");
  assert.equal(service().start(user, "lesson1").session?.id, start.id);
  assert.throws(() => study.start(user, "lesson2"), N4StudyError);
  const first = study.next(user, { sessionId: start.id, stepId: start.step.id }).session!;
  assert.equal(first.step.kind, "question");
  assert.ok(!JSON.stringify(first.step).includes("あす"));
  assert.throws(() => study.next(user, { sessionId: first.id, stepId: first.step.id }), N4StudyError);
  const input = { sessionId: first.id, stepId: first.step.id, elapsedMs: 250 };
  const wrong = { ...input, attemptId: "1", answer: "あしたち" };
  study.answer(user, wrong);
  study.answer(user, wrong);
  assert.equal(service().view(user).session?.step.kind, "question");
  const corrected = service().answer(user, { ...input, attemptId: "2", answer: "ashita" }).session!.step;
  assert.equal(corrected.kind, "question");
  assert.equal(corrected.feedback?.correct, true);
  const completed = study.next(user, input);
  assert.equal(completed.modules[0]?.lessons[0]?.status, "done");
  assert.equal(completed.modules[1]?.lessons[0]?.status, "ready");
  assert.equal(service().next(user, input).phase, "ready");
  const events = readLearnerEvents(database, user);
  assert.deepEqual(events.flatMap((event) => event.kind === "attempt" ?
    [[event.source, event.correct, event.strength, event.responseMs]] : []),
  [["n4-study", false, "strong", 250], ["n4-study", true, "weak", 250]]);
  assert.deepEqual(events.flatMap((event) => event.kind === "study_card_encountered" || event.kind === "study_lesson_completed"
    ? [[event.kind, event.level, event.targetId, event.contentVersion]] : []), [
    ["study_card_encountered", "N4", "card.lesson1", "r1"],
    ["study_lesson_completed", "N4", "lesson1", "r1"],
  ]);
});

test("N4 音频只向已经到达当前步骤的学员返回所属录音", (context) => {
  const { database, service } = fixture();
  context.after(() => database.close());
  const study = service();
  const start = study.start(user, "lesson1").session!;
  assert.equal(start.step.kind, "card");
  const key = (url: string | undefined) => url?.split("/").at(-1) ?? "";
  const wordKey = key(start.step.card.audio);
  const exampleKey = key(start.step.card.examples[0]?.audio);
  assert.equal(study.audioReference(user, wordKey)?.reference, "lesson1.word");
  assert.equal(study.audioReference(user, exampleKey)?.reference, "lesson1.example");
  assert.equal(study.audioReference("other", exampleKey), null);
  assert.equal(study.audioReference(user, "lesson2.example"), null);
  const questionStep = study.next(user, { sessionId: start.id, stepId: start.step.id }).session!.step;
  assert.equal(questionStep.kind, "question");
  const questionKey = key(questionStep.question.audio);
  assert.equal(study.audioReference(user, questionKey)?.reference, "lesson1.question");
  const clipKey = key(questionStep.question.audioClips?.[1]?.audio);
  assert.equal(questionStep.question.audioClips?.[1]?.role, "B");
  assert.equal(study.audioReference(user, clipKey)?.reference, "lesson1.clip-b");
  assert.equal(study.audioReference("other", questionKey), null);
  assert.equal(study.audioReference("other", clipKey), null);
});

test("N4 到期复习只选已学内容并保留 N5 与独立考查要求各自的记录", (context) => {
  const { database, service, nextDay } = fixture();
  context.after(() => database.close());
  const study = service();
  appendN5StudyAttempt(database, { userId: user, attemptId: "n5-1", day: "2026-12-04", sessionId: "n5-session", reviewDue: false,
    submission: { kind: "typed", value: "あした" }, evidence: { user, ts: "2026-12-04T02:00:00Z", item: "w.明日.1",
      dim: "读音", outcome: "pass", modality: "typed", evidence: "strong" } });
  assert.equal(study.view(user).due, 0);
  assert.throws(() => study.review(user), N4StudyError);
  const start = study.start(user, "lesson1").session!;
  const question = study.next(user, { sessionId: start.id, stepId: start.step.id }).session!;
  const input = { sessionId: question.id, stepId: question.step.id };
  assert.throws(() => study.reveal(user, input), N4StudyError);
  study.answer(user, { ...input, attemptId: "wrong", answer: "あしたち", elapsedMs: 240 });
  const revealed = study.reveal(user, input).session!.step;
  assert.equal(revealed.kind, "question");
  assert.deepEqual(revealed.feedback?.accepted, ["あす", "あした"]);
  study.next(user, input);
  nextDay();
  assert.equal(service().view(user).due, 1);
  const review = service().review(user).session!;
  assert.equal(review.mode, "review");
  assert.equal(review.total, 1);
  const reviewInput = { sessionId: review.id, stepId: review.step.id };
  study.answer(user, { ...reviewInput, attemptId: "right", answer: "アス", elapsedMs: 260 });
  study.next(user, reviewInput);
  assert.deepEqual(readLearnerEvidence(database, user).flatMap((event) => "outcome" in event ?
    [[event.item, event.outcome, event.evidence]] : []), [
    ["w.明日.1", "pass", "strong"], ["req.w.明日.1.formal-reading", "fail", "strong"],
    ["req.w.明日.1.formal-reading", "pass", "strong"],
  ]);
  assert.equal(service().view(user).modules[1]?.lessons[0]?.status, "ready");
});

test("N4 场景选择题使用已审选项，材料整体验证保留为弱证据", (context) => {
  const scene = lesson("scene", "n4.scene.1");
  Object.assign(scene.questions[0]!, { kind: "choice", options: ["老师", "来访者"], accepted: ["老师"], evidence: "weak" });
  const { database, service, nextDay } = fixture({ version: "r1", modules: [{ id: "m", title: "场景", lessons: [scene] }] });
  context.after(() => database.close());
  const study = service();
  const start = study.start(user, scene.id).session!;
  const question = study.next(user, { sessionId: start.id, stepId: start.step.id }).session!;
  const answer = { sessionId: question.id, stepId: question.step.id, attemptId: "1", answer: "不存在的选项", elapsedMs: 290 };
  assert.throws(() => study.answer(user, answer), N4StudyError);
  assert.equal(readLearnerEvents(database, user).filter(({ kind }) => kind === "attempt").length, 0);
  const skipped = study.answer(user, { ...answer, answer: "" });
  assert.equal(skipped.session?.step.kind, "question");
  assert.equal(skipped.session.step.feedback?.correct, false);
  const result = study.answer(user, { ...answer, attemptId: "2", answer: "老师" });
  assert.equal(result.session?.step.kind, "question");
  assert.equal(result.session.step.feedback?.correct, true);
  assert.equal(study.next(user, answer).phase, "done");
  nextDay();
  assert.equal(study.view(user).due, 0);
  assert.deepEqual(readLearnerEvidence(database, user).map((event) => "evidence" in event && event.evidence), ["weak", "weak"]);
});
