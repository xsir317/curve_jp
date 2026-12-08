import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { GET as getN1, POST as postN1 } from "../src/app/api/v1/n1-study/route.ts";
import { GET as getN2, POST as postN2 } from "../src/app/api/v1/n2-study/route.ts";
import { POST as saveProfile } from "../src/app/api/v1/profile/route.ts";
import { GET as getProgress } from "../src/app/api/v1/progress/route.ts";
import { GET as getToday } from "../src/app/api/v1/study/route.ts";
import { getAdvancedCourseLevels, getAdvancedFormalStudyCourse, loadAdvancedCourses, presentAdvancedStudyCopy } from "../src/content/advanced-course.ts";
import { createReviewedContentBatch, importReviewedContentBatch, reviewedContentDigest } from "../src/content/reviewed-content-db.ts";
import type { N3Course } from "../src/domain/n4-study.ts";
import type { N4StudyState, N4StudyStep } from "../src/domain/n4-study-session.ts";
import { Accounts } from "../src/server/accounts.ts";
import { getDatabase, openDatabase } from "../src/server/database.ts";
import { CourseStudyError, CourseStudyService } from "../src/server/formal-lesson-study.ts";
import { getFormalStudyServices } from "../src/server/formal-study-services.ts";
import { readLearnerEvents } from "../src/server/learner-events.ts";

const lessons = {
  N2: { courseId: "n2", title: "見通し", reading: "みとおし", meaning: "前景" },
  N1: { courseId: "n1", title: "顕著", reading: "けんちょ", meaning: "显著" },
} as const;

function fixture(context: TestContext, { omitted, status = "approved", corrupt = false, supplemented = false, lowWords = false, copyFrom,
  choiceCopy, choiceOptions }: {
  omitted?: "N2" | "N1"; status?: string; corrupt?: boolean; supplemented?: boolean; lowWords?: boolean; copyFrom?: string;
  choiceCopy?: Record<string, string[]>; choiceOptions?: string[];
} = {}) {
  const directory = mkdtempSync(join(tmpdir(), "curve-advanced-study-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const file = join(directory, "advanced.sqlite");
  const records = Object.entries(lessons).filter(([level]) => level !== omitted).flatMap(([level, row]) => {
    const { courseId, title, meaning, reading } = row;
    const cardId = `${courseId}-card`;
    const item = `${courseId}-point`;
    const modules: N3Course["modules"] = [{ id: level === "N2" ? "N2-M01" : `${courseId}-module`, title: "文字模块", lessons: [{
      id: `${courseId}-lesson`, title: "文字课程", cards: [{ id: cardId, kind: "vocabulary", title,
        explanation: meaning, reading, pointIds: [item], examples: [] }],
      questions: [choiceOptions && level === "N2" ? {
        id: `${courseId}-question`, cardId, item, kind: "choice", prompt: `${title}是什么？`,
        options: choiceOptions, accepted: [choiceOptions[1]], dimension: "知义", feedback: "结合句子理解这个词。",
      } : { id: `${courseId}-question`, cardId, item, kind: "reading", prompt: `${title}怎么读`,
        accepted: [reading], dimension: "读音", feedback: `「${title}」读作「${reading}」。` }],
    }] }];
    if (lowWords) {
      const lesson = modules[0].lessons[0];
      const id = `${courseId}-optional`;
      lesson.cards.push({ id, kind: "vocabulary", title: "運河", explanation: "运河", reading: "うんが",
        pointIds: [id], examples: [], importance: "low" });
      lesson.questions.push({ id: `${id}-reading`, cardId: id, item: id, kind: "reading", prompt: "運河怎么读？",
        accepted: ["うんが"], dimension: "读音", feedback: "「運河」读作「うんが」。" });
    }
    if (supplemented && level === "N2") {
      const lesson = modules[0].lessons[0];
      modules.push({ id: "N2-V01-B", title: "全量核心词汇增补", lessons: [{
        ...lesson, id: "N2-V01-B-L01",
        cards: lesson.cards.map((card) => ({ ...card, id: "N2-V01-B-V01" })),
        questions: lesson.questions.map((question) => ({ ...question, id: "N2-V01-B-Q01", cardId: "N2-V01-B-V01" })),
      }] });
      modules.push({ id: "N2-X01", title: "复核过的词汇增补", lessons: [{
        ...lesson, id: "N2-X01-L01",
        cards: lesson.cards.map((card) => ({ ...card, id: "N2-X01-V01" })),
        questions: lesson.questions.map((question) => ({ ...question, id: "N2-X01-Q01", cardId: "N2-X01-V01" })),
      }] });
      modules.push({ id: "N2-K01", title: "复核过的汉字增补", lessons: [{
        id: "N2-K01-L01", title: "整词认读",
        cards: [{ id: "N2-K01-K01", kind: "kanji", title: "券", reading: "けん", explanation: "入场券",
          examples: [{ text: "入場券", reading: "にゅうじょうけん", meaning: "入场券" }] }],
        questions: [{ id: "N2-K01-Q01", cardId: "N2-K01-K01", item: "N2-K01-K01", kind: "reading",
          prompt: "入場券怎么读", accepted: ["にゅうじょうけん"], dimension: "读音", feedback: "「入場券」读作「にゅうじょうけん」。" }],
      }] });
    }
    const content = { version: reviewedContentDigest(modules), modules };
    const course = { review: { status, ...(copyFrom && { copyFrom }), ...(choiceCopy && { choiceCopy }) }, content };
    const point = { review: { status, source: "外审样例" }, content: {
      id: item, levels: [level], type: "word", form: title, reading, sense: meaning, usage: [], corpus_freq: {},
      zh_relation: "无对应", explanation_id: `${courseId}-explanation`, relations: { prereq: [], confusable: [] },
    } };
    return [
      { kind: "course", id: courseId, version: reviewedContentDigest(course), payload: course },
      { kind: "point", id: item, version: corrupt ? "invalid" : reviewedContentDigest(point), payload: point },
    ];
  });
  const batch = createReviewedContentBatch("advanced-text-courses", ["test fixture"], records);
  const db = new DatabaseSync(file);
  try {
    assert.equal(importReviewedContentBatch(db, batch), records.length);
    assert.equal(importReviewedContentBatch(db, batch), 0);
  } finally {
    db.close();
  }
  return file;
}

test("高级文字课程必须同时包含完整且通过摘要校验的两级已审内容", (context) => {
  const file = fixture(context);
  const courses = loadAdvancedCourses(file);
  assert.deepEqual(getAdvancedCourseLevels({ NODE_ENV: "test", CURVE_ADVANCED_CONTENT_DB: file }), ["N2", "N1"]);
  assert.deepEqual(getAdvancedCourseLevels({ NODE_ENV: "production", CURVE_ADVANCED_CONTENT_DB: file }), []);
  assert.deepEqual(getAdvancedCourseLevels({ NODE_ENV: "test" }), []);
  assert.equal(courses.N2.modules[0].lessons[0].cards[0].zhRelation, "无对应");
  assert.equal(Object.hasOwn(courses.N2.modules[0].lessons[0].cards[0], "zhTrap"), false);
  assert.equal(courses.N1.modules[0].lessons[0].questions[0].answerMode, "kana");
  assert.throws(() => loadAdvancedCourses(fixture(context, { omitted: "N1" })), /N1/u);
  assert.throws(() => loadAdvancedCourses(fixture(context, { status: "draft" })), /已审核/u);
  assert.throws(() => loadAdvancedCourses(fixture(context, { corrupt: true })), /摘要/u);
});

test("生产只在邀请试用中开放摘要匹配的高级文字包", (context) => {
  const file = fixture(context);
  const hash = createHash("sha256").update(readFileSync(file)).digest("hex");
  const env: NodeJS.ProcessEnv = { NODE_ENV: "production", CURVE_CONTENT_SCOPE: "trial",
    CURVE_ADVANCED_CONTENT_DB: file, CURVE_ADVANCED_CONTENT_SHA256: hash };
  assert.deepEqual(getAdvancedCourseLevels(env), ["N2", "N1"]);
  assert.deepEqual(getAdvancedCourseLevels({ ...env, CURVE_CONTENT_SCOPE: "published" }), []);
  assert.throws(() => getAdvancedCourseLevels({ ...env, CURVE_ADVANCED_CONTENT_SHA256: "0".repeat(64) }), /摘要/u);
  assert.throws(() => getAdvancedCourseLevels({ ...env, CURVE_ADVANCED_CONTENT_DB: "" }), /路径/u);
  assert.throws(() => getAdvancedCourseLevels({ ...env, CURVE_ADVANCED_CONTENT_SHA256: "" }), /摘要/u);
});

test("已保存的高级课只替换明确对应旧版本的可见文字", (context) => {
  const copyFrom = "a".repeat(64);
  const env: NodeJS.ProcessEnv = { NODE_ENV: "test", CURVE_ADVANCED_CONTENT_DB: fixture(context, { copyFrom }) };
  const source = getAdvancedFormalStudyCourse("N2", env)!.modules[0].lessons[0];
  const oldCard: N4StudyStep = { id: "saved-card", kind: "card", card: { ...source.cards[0], explanation: "旧讲解编号" } };
  const oldQuestion: N4StudyStep = { id: "saved-exercise", kind: "question",
    question: { id: source.questions[0].id, kind: "reading", prompt: "旧题面编号" },
    feedback: { correct: true, message: "旧反馈编号" } };
  assert.deepEqual(presentAdvancedStudyCopy("N2", copyFrom, oldCard, undefined, env), {
    ...oldCard, card: { ...oldCard.card, explanation: source.cards[0].explanation },
  });
  assert.deepEqual(presentAdvancedStudyCopy("N2", copyFrom, oldQuestion, undefined, env), {
    ...oldQuestion, question: { ...oldQuestion.question, prompt: source.questions[0].prompt },
    feedback: { correct: true, message: source.questions[0].feedback },
  });
  const wrong = { ...oldQuestion, feedback: { correct: false, message: "再试一次。" } };
  assert.deepEqual(presentAdvancedStudyCopy("N2", copyFrom, wrong, undefined, env), { ...wrong,
    question: { ...wrong.question, prompt: source.questions[0].prompt },
  });
  assert.equal(presentAdvancedStudyCopy("N4", copyFrom, oldCard, undefined, env), oldCard);
});

test("更早的学习断点只有在单步教学与判分一致时才显示新版文字", (context) => {
  const earlier = "b".repeat(64);
  const env: NodeJS.ProcessEnv = { NODE_ENV: "test", CURVE_ADVANCED_CONTENT_DB: fixture(context, { copyFrom: "a".repeat(64) }) };
  const { cards: [card], questions: [question] } = getAdvancedFormalStudyCourse("N2", env)!.modules[0].lessons[0];
  const savedCard: N4StudyStep = { id: "older-card", kind: "card", card: { ...card, explanation: "较早的讲解" } };
  const savedQuestion: N4StudyStep = { id: "older-question", kind: "question",
    question: { id: question.id, kind: question.kind, prompt: "较早的题面" } };
  assert.deepEqual(presentAdvancedStudyCopy("N2", earlier, savedCard, undefined, env),
    { ...savedCard, card: { ...savedCard.card, explanation: card.explanation } });
  const changedCard = { ...savedCard, card: { ...savedCard.card, title: "另一张卡" } };
  assert.equal(presentAdvancedStudyCopy("N2", earlier, changedCard, undefined, env), changedCard);
  assert.deepEqual(presentAdvancedStudyCopy("N2", earlier, savedQuestion, question, env),
    { ...savedQuestion, question: { ...savedQuestion.question, prompt: question.prompt } });
  assert.equal(presentAdvancedStudyCopy("N2", earlier, savedQuestion, { ...question, accepted: ["别的答案"] }, env), savedQuestion);
});

test("旧课沿用选项顺序和断点，接受新版或旧版选项并正确判分", (context) => {
  const oldOptions = ["旧错项 A", "旧正答 B", "旧错项 C"];
  const newOptions = ["新错项 A", "新正答 B", "新错项 C"];
  const before = loadAdvancedCourses(fixture(context, { choiceOptions: oldOptions })).N2;
  const env: NodeJS.ProcessEnv = { NODE_ENV: "test", CURVE_ADVANCED_CONTENT_DB: fixture(context, {
    copyFrom: "a".repeat(64), choiceCopy: { "n2-question": oldOptions }, choiceOptions: newOptions,
  }) };
  const after = getAdvancedFormalStudyCourse("N2", env)!;
  const db = openDatabase(":memory:");
  context.after(() => db.close());
  const oldService = new CourseStudyService(db, "N2", before);
  const newService = new CourseStudyService(db, "N2", after, {
    presentStep: (level, version, step, question) => presentAdvancedStudyCopy(level, version, step, question, env),
  });
  const accounts = new Accounts(db);
  for (const [name, answer] of [["updated-label", newOptions[1]], ["stale-label", oldOptions[1]], ["reveal-label", null]] as const) {
    const user = accounts.register({ username: name, password: randomUUID(), inviteCode: accounts.createInvite() }).userId;
    const started = oldService.start(user, "n2-lesson").session!;
    const old = oldService.next(user, { sessionId: started.id, stepId: started.step.id }).session!;
    assert.equal(old.step.kind, "question");
    const saved = () => db.prepare("SELECT plan FROM formal_study_sessions WHERE id = ?").get(old.id);
    const snapshot = saved();
    const shown = newService.view(user).session!;
    assert.equal(shown.id, old.id);
    assert.equal(shown.cursor, old.cursor);
    assert.equal(shown.step.kind, "question");
    assert.deepEqual(shown.step.question.options, old.step.question.options?.map((option) => newOptions[oldOptions.indexOf(option)]));
    assert.deepEqual(saved(), snapshot);
    const position = { sessionId: shown.id, stepId: shown.step.id };
    const submit = (value: string) => newService.answer(user, { ...position, answer: value, attemptId: randomUUID(), elapsedMs: 140 })
      .session?.step;
    assert.throws(() => submit("未显示的选项"), CourseStudyError);
    const wrong = submit(newOptions[0]);
    assert.ok(wrong?.kind === "question" && wrong.feedback?.correct === false);
    const result = answer === null ? newService.reveal(user, position).session?.step : submit(answer);
    assert.ok(result?.kind === "question");
    if (answer === null) assert.deepEqual(result.feedback?.accepted, [newOptions[1]]);
    else assert.equal(result.feedback?.correct, true);
    assert.deepEqual(saved(), snapshot);
  }
});

test("已验证的高级课程由首页、设置及课程入口共同复用", async (context) => {
  const env: NodeJS.ProcessEnv = { NODE_ENV: "test", CURVE_ADVANCED_CONTENT_DB: fixture(context) };
  assert.deepEqual(getAdvancedCourseLevels(env), ["N2", "N1"]);
  const first = getAdvancedFormalStudyCourse("N2", env);
  assert.ok(first);
  const routeModule = new URL("../src/content/advanced-course.ts", import.meta.url);
  routeModule.searchParams.set("bundle", "advanced-route");
  const { getAdvancedFormalStudyCourse: fromRoute } = await import(routeModule.href) as typeof import("../src/content/advanced-course.ts");
  assert.equal(fromRoute("N2", env), first);
  assert.ok(fromRoute("N2", { ...env, CURVE_ADVANCED_CONTENT_DB: fixture(context, { supplemented: true }) })?.modules
    .some(({ id }) => id === "N2-X01"));
  assert.equal(fromRoute("N2", { ...env, NODE_ENV: "production" }), null);
});

test("N1、N2 低重要词可选学，关闭后暂停，重新开启可从原步骤继续", (context) => {
  const courses = loadAdvancedCourses(fixture(context, { lowWords: true }));
  using db = openDatabase(":memory:");
  const accounts = new Accounts(db);
  const profile = { goals: ["jlpt"], minutes: 30, domains: [] };
  const clock = () => new Date("2026-12-07T04:00:00Z");
  for (const level of ["N2", "N1"] as const) {
    const { userId, token } = accounts.register({ username: `elective-${level}`, password: "local-test-password",
      inviteCode: accounts.createInvite() });
    accounts.saveProfile(userId, profile);
    const service = new CourseStudyService(db, level, courses[level], { clock });
    const [core] = service.view(userId).modules[0].lessons;
    const electiveId = `${core.id}-elective`;
    assert.equal(service.view(userId).modules.length, 1);
    assert.throws(() => service.start(userId, electiveId), CourseStudyError);
    const coreSession = service.start(userId, core.id).session!;
    assert.equal(coreSession.total, 2);
    const reading = service.next(userId, { sessionId: coreSession.id, stepId: coreSession.step.id }).session!;
    service.answer(userId, { sessionId: reading.id, stepId: reading.step.id, attemptId: randomUUID(),
      answer: lessons[level].reading, elapsedMs: 500 });
    service.next(userId, { sessionId: reading.id, stepId: reading.step.id });
    assert.equal(service.hasCompletedCurriculum(userId), true);

    accounts.saveProfile(userId, { ...profile, includeAdvancedElectives: true });
    accounts.saveProfile(userId, { ...profile, minutes: 20 });
    assert.equal(accounts.getSession(token)?.profile?.includeAdvancedElectives, true);
    const electiveModule = service.view(userId).modules.at(-1);
    assert.equal(electiveModule?.elective, true);
    assert.equal(electiveModule.lessons[0].id, electiveId);
    assert.equal(electiveModule.lessons[0].title, `${core.title}（选修）`);
    const elective = service.start(userId, electiveId).session!;
    assert.equal(elective.step.kind, "card");
    assert.equal(elective.title, `${core.title}（选修）`);
    const next = service.next(userId, { sessionId: elective.id, stepId: elective.step.id }).session!;
    accounts.saveProfile(userId, { ...profile, includeAdvancedElectives: false });
    assert.equal(service.view(userId).session, undefined);
    assert.equal(service.view(userId).modules.length, 1);
    assert.ok(service.reviewCandidates(userId).every(({ question }) => question.item !== `${level.toLowerCase()}-optional`));
    assert.throws(() => service.answer(userId, { sessionId: next.id, stepId: next.step.id, attemptId: randomUUID(),
      answer: "うんが", elapsedMs: 500 }), CourseStudyError);
    accounts.saveProfile(userId, { ...profile, includeAdvancedElectives: true });
    assert.deepEqual(service.view(userId).session, next);
    service.answer(userId, { sessionId: next.id, stepId: next.step.id, attemptId: randomUUID(), answer: "うんが", elapsedMs: 500 });
    service.next(userId, { sessionId: next.id, stepId: next.step.id });
    assert.equal(service.view(userId).modules.at(-1)?.lessons[0].status, "done");
    assert.ok(service.reviewCandidates(userId).some(({ question }) => question.item === `${level.toLowerCase()}-optional`));
  }
});

test("升级时已开始的高级旧课沿用原题，已完成的低重要词可复用原进度", (context) => {
  const { N2: course } = loadAdvancedCourses(fixture(context, { lowWords: true }));
  using db = openDatabase(":memory:");
  const accounts = new Accounts(db);
  const { userId } = accounts.register({ username: "elective-legacy", password: "local-test-password", inviteCode: accounts.createInvite() });
  const profile = { goals: ["jlpt"], minutes: 30, domains: [] };
  accounts.saveProfile(userId, profile);
  const clock = () => new Date("2026-12-07T04:00:00Z");
  const legacy = new CourseStudyService(db, "N2", { ...course, level: "N4" }, { clock });
  let session = legacy.start(userId, course.modules[0].lessons[0].id).session;
  assert.equal(session?.total, 4);
  const updated = new CourseStudyService(db, "N2", course, { clock });
  assert.deepEqual(updated.view(userId).session, session);
  let passed = 0;
  while (session) {
    const sessionId: string = session.id;
    const step: N4StudyStep = session.step;
    if (step.kind === "question") {
      const answer = step.question.id.endsWith("optional-reading") ? "うんが" : "みとおし";
      const result = updated.answer(userId, { sessionId, stepId: step.id, answer, attemptId: randomUUID(), elapsedMs: 500 });
      assert.ok(result.session?.step.kind === "question" && result.session.step.feedback?.correct);
      passed++;
    }
    session = updated.next(userId, { sessionId, stepId: step.id }).session;
  }
  assert.equal(passed, 2);
  assert.equal(updated.view(userId).modules.length, 1);
  accounts.saveProfile(userId, { ...profile, includeAdvancedElectives: true });
  assert.equal(updated.view(userId).modules.at(-1)?.lessons[0].status, "done");
});

test("开发挂载后允许确认高级起点、按级开始和续做、移除挂载后可在同一学员库恢复续做", async (context) => {
  const file = fixture(context);
  const original = { NODE_ENV: process.env.NODE_ENV, CURVE_DB_PATH: process.env.CURVE_DB_PATH,
    CURVE_CONTENT_SCOPE: process.env.CURVE_CONTENT_SCOPE, CURVE_ADVANCED_CONTENT_DB: process.env.CURVE_ADVANCED_CONTENT_DB };
  context.after(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  Object.assign(process.env, { NODE_ENV: "test", CURVE_DB_PATH: ":memory:", CURVE_CONTENT_SCOPE: "trial" });
  delete process.env.CURVE_ADVANCED_CONTENT_DB;
  const database = getDatabase();
  const accounts = new Accounts(database);
  const register = (username: string) => accounts.register({ username, password: "local-test-password",
    inviteCode: accounts.createInvite() });
  const learners = { N2: register("adv-n2"), N1: register("adv-n1") };
  const request = (path: string, token: string, value?: object) => new Request(`http://curve.test/api/v1/${path}`, {
    headers: { cookie: `curve_session=${token}`, ...(value && { "content-type": "application/json" }) },
    ...(value && { method: "POST", body: JSON.stringify(value) }),
  });
  const profile = { goals: ["jlpt"], minutes: 15, domains: [] };
  const confirm = (level: "N2" | "N1") => saveProfile(request("profile", learners[level].token, { ...profile, startingLevel: level }));
  assert.equal((await confirm("N2")).status, 400);
  process.env.CURVE_ADVANCED_CONTENT_DB = file;
  Object.assign(process.env, { NODE_ENV: "production", CURVE_CONTENT_SCOPE: "published" });
  assert.equal((await confirm("N2")).status, 400);
  Object.assign(process.env, { NODE_ENV: "test", CURVE_CONTENT_SCOPE: "trial" });
  for (const level of ["N2", "N1"] as const) {
    const response = await confirm(level);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).account.profile.formalStartingLevel, level);
  }
  const electiveToken = register("adv-elective-profile").token;
  const electiveOn = await saveProfile(request("profile", electiveToken, { ...profile, includeAdvancedElectives: true }));
  assert.equal(electiveOn.status, 200);
  assert.equal((await electiveOn.json()).account.profile.includeAdvancedElectives, true);
  const electiveOff = await saveProfile(request("profile", electiveToken, { ...profile, includeAdvancedElectives: false }));
  assert.equal((await electiveOff.json()).account.profile.includeAdvancedElectives, undefined);
  const n2 = await (await getToday(request("study", learners.N2.token))).json();
  assert.equal(n2.n2StudyEnabled, true);
  assert.equal(n2.n1StudyEnabled, undefined);
  const n1 = await (await getToday(request("study", learners.N1.token))).json();
  assert.equal(n1.n2StudyEnabled, undefined);
  assert.equal(n1.n1StudyEnabled, true);
  assert.equal(n1.starterEnabled, false);
  accounts.saveProfile(learners.N1.userId, { ...profile, supplementalLevels: ["N2"] });
  for (const level of ["N3", "N4"] as const) {
    const lower = register(`adv-from-${level}`);
    assert.equal((await saveProfile(request("profile", lower.token, { ...profile, startingLevel: level }))).status, 200);
    const dashboard = await (await getToday(request("study", lower.token))).json();
    assert.equal(dashboard.n2StudyEnabled, undefined);
    assert.equal(dashboard.n1StudyEnabled, undefined);
    assert.equal((await (await getN2(request("n2-study", lower.token))).json()).phase, "locked");
  }
  assert.equal((await (await getN2(request("n2-study", learners.N1.token))).json()).phase, "ready");
  assert.equal((await (await getN1(request("n1-study", learners.N2.token))).json()).phase, "locked");

  for (const [level, get, post] of [["N2", getN2, postN2], ["N1", getN1, postN1]] as const) {
    const { token, userId } = learners[level];
    const { courseId, reading } = lessons[level];
    const path = `${courseId}-study`;
    const state = async (response: Response): Promise<N4StudyState> => {
      assert.equal(response.status, 200);
      return response.json();
    };
    const opened = (await state(await post(request(path, token, { action: "start", lessonId: `${courseId}-lesson` })))).session;
    assert.ok(opened?.step.kind === "card");
    const exercise = (await state(await post(request(path, token, { action: "next", sessionId: opened.id, stepId: opened.step.id })))).session;
    assert.ok(exercise?.step.kind === "question");
    assert.equal(exercise.step.question.audio, undefined);
    assert.doesNotMatch(JSON.stringify(exercise.step.question), /"accepted"/u);
    delete process.env.CURVE_ADVANCED_CONTENT_DB;
    assert.equal((await get(request(path, token))).status, 404);
    process.env.CURVE_ADVANCED_CONTENT_DB = file;
    assert.deepEqual((await state(await get(request(path, token)))).session, exercise);
    const input = { sessionId: exercise.id, stepId: exercise.step.id };
    const answer = { action: "answer", ...input, attemptId: randomUUID(), elapsedMs: 550, answer: reading };
    const answered = (await state(await post(request(path, token, answer)))).session;
    assert.ok(answered?.step.kind === "question" && answered.step.feedback?.correct);
    assert.deepEqual((await state(await post(request(path, token, answer)))).session, answered);
    const finished = await state(await post(request(path, token, { action: "next", ...input })));
    assert.equal(finished.modules[0].lessons[0].status, "done");
    assert.deepEqual(readLearnerEvents(database, userId).filter(({ source }) => source === path).map(({ kind }) => kind),
      ["study_card_encountered", "attempt", "study_lesson_completed"]);
    assert.ok(getFormalStudyServices()[courseId]?.reviewCandidates(userId).some(({ question }) => question.level === level));
  }
  assert.equal(getFormalStudyServices().n1?.view(learners.N2.userId).phase, "ready");
  process.env.CURVE_ADVANCED_CONTENT_DB = fixture(context, { supplemented: true });
  const withSupplement = getFormalStudyServices();
  assert.equal(withSupplement.n2?.view(learners.N2.userId).modules[1].lessons[0].status, "ready");
  assert.equal(withSupplement.n1?.view(learners.N2.userId).phase, "ready",
    "词汇与汉字增补课不延后基础主题课完成后的 N1 解锁");
  const progress = await getProgress(request("progress", learners.N1.token));
  assert.equal(progress.status, 200);
  assert.equal((await progress.json()).formalStudy.dimensions.find(({ dimension }: { dimension: string }) => dimension === "读音").assessed, 1);
  Object.assign(process.env, { NODE_ENV: "production", CURVE_CONTENT_SCOPE: "published" });
  const hidden = await getN1(request("n1-study", learners.N1.token));
  assert.equal(hidden.status, 404);
  const productionToday = await (await getToday(request("study", learners.N1.token))).json();
  assert.equal(productionToday.n2StudyEnabled, undefined);
  assert.equal(productionToday.n1StudyEnabled, undefined);
});
