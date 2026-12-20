import assert from "node:assert/strict";
import { ReviewTrace } from "./study-rehearsal.ts";
import { randomUUID } from "node:crypto";
import { statSync } from "node:fs";
import { readN5TeachingCatalog } from "../src/content/load.ts";
import { getN4AudioPath, getN4CoursePackage } from "../src/content/n4-course.ts";
import { loadN5StudyCurriculum } from "../src/content/n5-study-curriculum.ts";
import type { LearningStartingLevel } from "../src/domain/learning-start.ts";
import type { N4StudyState } from "../src/domain/n4-study-session.ts";
import { Accounts, readStartingLevel } from "../src/server/accounts.ts";
import { openDatabase } from "../src/server/database.ts";
import { appendLearnerMilestone, appendN5StudyAttempt, readLearnerEvents } from "../src/server/learner-events.ts";
import { N4StudyService } from "../src/server/n4-study.ts";
import { N5StudyService } from "../src/server/n5-study.ts";
import { studyDay } from "../src/server/learning-activity.ts";
import { formalStudyRemaining } from "../src/server/formal-study-quota.ts";
import { readFormalStudySession } from "../src/server/formal-study-store.ts";

const pkg = getN4CoursePackage();
const n5Directory = process.argv[2];
assert.ok(pkg, "在 trial 模式挂载已编译的 N4 课程包。");
const { course, audio: audioVersions } = pkg;
assert.ok(n5Directory, "提供用于回归的已审 N5 教学包目录。");
const n5Catalog = readN5TeachingCatalog(n5Directory);
assert.ok(n5Catalog, "正式 N5 教学目录存在。");
const n5Course = loadN5StudyCurriculum(n5Catalog, n5Directory);

const db = openDatabase(":memory:");
try {
  let now = new Date("2026-12-03T04:00:00.000Z");
  const clock = () => now;
  const accounts = new Accounts(db);
  const register = (username: string, startingLevel?: LearningStartingLevel, minutes = 20) => {
    const { userId } = accounts.register({ username, password: randomUUID(), inviteCode: accounts.createInvite() });
    accounts.saveProfile(userId, { minutes, goals: ["jlpt"], domains: [], startingLevel });
    return userId;
  };
  const user = register("n4-rehearsal");
  const other = register("n4-other");
  const advanced = register("n4-advanced", "N4", 1440);
  const n5 = new N5StudyService(db, n5Catalog, n5Course, { clock });
  const n4 = new N4StudyService(db, course, {
    clock, audioVersions, eligible: (id) => readStartingLevel(db, id) === "N4" || n5.hasCompletedCurriculum(id),
  });
  assert.equal(n5.view(advanced).phase, "locked", "N4 起点默认不补学 N5。");
  accounts.saveProfile(advanced, { minutes: 1440, goals: ["jlpt"], domains: [], supplementalLevels: ["N5"] });
  assert.equal(n5.view(advanced).phase, "ready", "选择补学后开放 N5。");
  assert.equal(n4.view(advanced).phase, "ready", "确认 N4 起点后直接开放 N4。");
  assert.ok(n4.start(advanced, course.modules[0].lessons[0].id).session);
  assert.ok(n5.start(advanced).session);
  assert.equal(formalStudyRemaining(db, advanced, now), 0, "两级共用当日 40 项额度。");
  assert.deepEqual(readLearnerEvents(db, advanced), [], "自选起点和开课没有写入通过或掌握证据。");
  assert.equal(n5.view(user).phase, "locked");
  assert.equal(n4.view(user).phase, "locked", "新账号不能开始 N4。");
  appendLearnerMilestone(db, { userId: user, kind: "exit_passed", targetId: "hiragana-rehearsal", occurredAt: now.toISOString() });
  for (const { id } of n5Catalog.starterLessons.filter(({ optional }) => !optional)) {
    appendLearnerMilestone(db, { userId: user, kind: "starter_completed", targetId: id, occurredAt: now.toISOString() });
  }
  db.prepare(`INSERT INTO learning_sessions (id, user_id, day, mode, steps_json, step_count, kana_script)
    VALUES ('katakana-rehearsal', ?, ?, 'exit', '[]', 0, 'katakana')`).run(user, studyDay(now));
  appendLearnerMilestone(db, { userId: user, kind: "exit_passed", targetId: "katakana-rehearsal", occurredAt: now.toISOString() });
  assert.equal(n5.view(user).phase, "ready", "核心起步与假名验证后进入 N5 日课。");
  assert.equal(n4.view(user).phase, "locked", "核心起步与假名验证后仍须完成 N5 日课。");

  // Seed reviewed dimensions to exercise the release gate on the actual N5 catalog.
  // The separate N5 rehearsal covers earning these results through daily sessions.
  const requirements = n5Course.units.flatMap(({ id, questions }) =>
    [...new Set(questions.map(({ dimension }) => dimension))].map((dimension) => ({ id, dimension })));
  const finalRequirement = requirements.pop();
  assert.ok(finalRequirement);
  const seedSession = randomUUID();
  function seedN5Pass({ id, dimension }: (typeof requirements)[number], strength: "strong" | "weak") {
    assert.ok(appendN5StudyAttempt(db, {
      userId: user, attemptId: randomUUID(), day: studyDay(now), sessionId: seedSession,
      evidence: { user, ts: now.toISOString(), item: id, dim: dimension, outcome: "pass", evidence: strength, modality: "typed" },
      reviewDue: false, submission: { kind: "typed", value: "隔离验收记录" },
    }));
  }
  requirements.forEach((requirement) => seedN5Pass(requirement, "strong"));
  seedN5Pass(finalRequirement, "weak");
  assert.equal(n5.view(user).progress?.covered, n5Course.units.length - 1);
  assert.equal(n4.view(user).phase, "locked", "最后一个维度的弱证据不足以开放 N4。");
  seedN5Pass(finalRequirement, "strong");
  const n5Verified = n5.view(user).progress?.covered;
  assert.equal(n5Verified, n5Course.units.length);

  now = new Date(now.getTime() + 86_400_000);
  // Leave room in the shared review budget for N4 while preserving an unfinished N5 session.
  accounts.saveProfile(user, { minutes: 5, goals: ["jlpt"], domains: [] });
  const n5Original = n5.start(user);
  assert.ok(n5Original.session && (n5Original.session.step.kind === "review" || n5Original.session.step.reviewPreview), "正式日课已学完仍能开始 N5 到期复习。");
  assert.equal(n4.view(user).phase, "ready", "N4 开放无需等待选修或完成进行中的 N5 复习。");
  const allCards = new Map(course.modules.flatMap(({ lessons }) => lessons.flatMap(({ cards }) =>
    cards.map((card) => [card.id, card] as const))));
  const allQuestions = new Map(course.modules.flatMap(({ lessons }) => lessons.flatMap(({ questions }) =>
    questions.map((question) => [question.id, question] as const))));

  let attempts = 0;
  let reviews = 0;
  let sceneQuestions = 0;
  const files = new Set<string>();
  function checkAudio(uri: string, reference: string) {
    const key = uri.split("/").at(-1)!;
    assert.notEqual(uri, reference, "客户端只获得当前学习步骤的播放标识。");
    assert.deepEqual(n4.audioReference(user, key), { reference, revision: audioVersions[reference] });
    assert.equal(n4.audioReference(other, key), null, "其他已登录用户不能使用播放标识。");
    const path = getN4AudioPath(reference, audioVersions[reference]);
    assert.ok(path && statSync(path).size > 0, reference);
    files.add(reference);
  }

  const trace = new ReviewTrace();
  function finish(initial: N4StudyState, probe: boolean) {
    const reviewTimes = initial.session?.mode === "review"
      ? new Map(n4.reviewCandidates(user).map(({ question }) => [question.id, question.estimatedSeconds])) : undefined;
    trace.nextSession();
    const taught = new Set<string>();
    const practiced = new Set<string>();
    let state = initial;
    let checkedError = false;
    while (state.session) {
      const { id: sessionId, step, mode } = state.session;
      const stepRequest = { sessionId, stepId: step.id };
      if (step.kind === "card") {
        if (mode === "review") {
          assert.ok(step.reviewPreview);
          trace.preview(step.card.id);
        } else taught.add(step.card.id);
        const card = allCards.get(step.card.id)!;
        if (step.card.audio && card.audio) checkAudio(step.card.audio, card.audio);
        step.card.examples.forEach(({ audio }, index) => {
          if (audio && card.examples[index].audio) checkAudio(audio, card.examples[index].audio!);
        });
      } else {
        const question = allQuestions.get(step.question.id)!;
        assert.ok(question, step.question.id);
        if (mode === "lesson") {
          assert.ok(taught.has(question.cardId), "新学练习须在对应教学卡后");
          assert.ok(!practiced.has(question.id), "间隔练习不能重复投放同一道题");
          practiced.add(question.id);
        }
        assert.ok(!("accepted" in step.question) && !step.feedback, "初次出题不包含判分键。");
        if (question.audio) checkAudio(step.question.audio!, question.audio);
        question.audioClips?.forEach(({ audio }, index) => checkAudio(step.question.audioClips![index].audio, audio));
        if (question.cardId.startsWith("card.n4.n4-m")) sceneQuestions++;
        if (probe && !checkedError) {
          const wrong = question.options?.find((option) => !question.accepted.includes(option)) ?? "あいうえお";
          const request = { ...stepRequest, attemptId: randomUUID(), answer: wrong, elapsedMs: 470 };
          const failed = n4.answer(user, request);
          const feedback = failed.session?.step;
          assert.ok(feedback?.kind === "question" && feedback.feedback?.correct === false && !feedback.feedback.accepted);
          assert.deepEqual(n4.answer(user, request).session, failed.session, "网络重交不产生新作答。");
          assert.deepEqual(n4.view(user).session, failed.session, "刷新恢复错误反馈。");
          assert.throws(() => n4.next(user, stepRequest), /参考答案/u);
          const revealed = n4.reveal(user, stepRequest).session?.step;
          assert.ok(revealed?.kind === "question" && revealed.feedback?.accepted?.includes(question.accepted[0]));
          checkedError = true;
        } else {
          const variant = question.accepted.at(-1)!;
          const attemptId = randomUUID();
          if (reviewTimes) trace.answer(step.id + ":" + attemptId, question.cardId, reviewTimes.get(question.id)!);
          const submitted = n4.answer(user, { ...stepRequest, attemptId, answer: variant, elapsedMs: 713 });
          assert.ok(submitted.session?.step.kind === "question" && submitted.session.step.feedback?.correct, question.id);
        }
        attempts++;
        if (mode === "review") reviews++;
      }
      state = n4.next(user, stepRequest);
    }
    return practiced;
  }

  for (const module of course.modules) {
    accounts.saveProfile(user, { minutes: 1440, goals: ["jlpt"], domains: [] });
    const before = { attempts, reviews, sceneQuestions };
    if (module.lessons.length > 1) assert.throws(() => n4.start(user, module.lessons[1].id), /按顺序/u);
    for (const [index, lesson] of module.lessons.entries()) {
      now = new Date(now.getTime() + 86_400_000);
      const started = n4.start(user, lesson.id);
      assert.deepEqual(n4.view(user).session, started.session);
      assert.deepEqual(finish(started, index === 0), new Set(lesson.questions.map(({ id }) => id)), "新学保留全部原题");
      assert.equal(n4.view(user).modules.find(({ id }) => id === module.id)?.lessons[index].status, "done");
    }
    accounts.saveProfile(user, { minutes: 20, goals: ["jlpt"], domains: [] });
    now = new Date(now.getTime() + 8 * 86_400_000);
    assert.ok(n4.view(user).due > 0, `${module.id} 进入到期复习。`);
    const review = n4.review(user);
    assert.ok(review.session);
    finish(review, false);
    assert.ok(trace.seconds + n5Original.session.estimatedSeconds <= 20 * 60, "跨级复习服从同一时间预算。");
    assert.deepEqual(n5.view(user).session, n5Original.session, "N4 学习期间保留同一账号已有 N5 日课断点。");
    assert.equal(sceneQuestions - before.sceneQuestions, 2);
    console.log(JSON.stringify({ module: module.id, lessons: module.lessons.length,
      lessonQuestions: attempts - before.attempts - (reviews - before.reviews),
      reviewQuestions: reviews - before.reviews, sceneQuestions: 2 }));
  }

  const verification = n4.view(user);
  assert.ok(verification.modules.flatMap(({ lessons }) => lessons).every(({ status }) => status === "done"));
  assert.equal(n4.view(other).phase, "locked", "同一教学包的另一位新学员仍须完成 N5。");
  const evidence = readLearnerEvents(db, user).filter((event) => event.kind === "attempt")
    .filter(({ source }) => source === "n4-study");
  trace.verify(evidence);
  assert.equal(evidence.length, attempts, "每个答题步骤对应一条学习事件，重交不新增。");
  assert.equal(evidence.filter(({ correct }) => correct === false).length, 7);
  assert.equal(evidence.filter(({ evidence }) => evidence && "dim" in evidence && evidence.evidence === "weak").length >= 14, true);
  assert.equal(files.size, 1406, "当前步骤能访问每一处已审录音引用。");
  const { id: n5SessionId, completed, step: n5Step } = n5Original.session;
  const n5Snapshot = readFormalStudySession(db, user, "N5");
  assert.ok(n5Snapshot, "原 N5 会话仍保存在共用会话表。");
  const n5Plan = JSON.parse(n5Snapshot.plan);
  let n5State = n5Step.question
    ? n5.answer(user, { attemptId: randomUUID(), sessionId: n5SessionId, questionId: n5Step.question.id,
      answer: n5Plan.steps[completed].grading.accepted[0], elapsedMs: 713 })
    : n5.next(user, { sessionId: n5SessionId, stepId: n5Step.id });
  while (n5State.session?.step.reviewPreview && !n5State.session.step.question) {
    n5State = n5.next(user, { sessionId: n5SessionId, stepId: n5State.session.step.id });
  }
  if (n5State.session?.step.question && !n5State.session.step.feedback) {
    n5State = n5.answer(user, { attemptId: randomUUID(), sessionId: n5SessionId, questionId: n5State.session.step.question.id,
      answer: n5Plan.steps[n5State.session.completed].grading.accepted[0], elapsedMs: 713 });
  }
  assert.equal(n5State.session?.step.feedback?.correct, true, "N4 全课程后原 N5 会话仍能按原判分继续。");
  assert.equal(db.prepare("PRAGMA quick_check").get()?.quick_check, "ok");
  console.log(JSON.stringify({ n5Verified, modules: verification.modules.length, attempts, reviews, guided: trace.guided, sceneQuestions, audioReferences: files.size }));
} finally {
  db.close();
}
