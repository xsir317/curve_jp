import assert from "node:assert/strict";
import { ReviewTrace } from "./study-rehearsal.ts";
import { randomUUID } from "node:crypto";
import { readMountedFixedListening } from "../src/content/fixed-listening.ts";
import { readN5TeachingCatalog } from "../src/content/load.ts";
import { loadN5StudyCurriculum } from "../src/content/n5-study-curriculum.ts";
import { Accounts } from "../src/server/accounts.ts";
import { openDatabase } from "../src/server/database.ts";
import { FixedListening } from "../src/server/fixed-listening.ts";
import { readFormalStudySession } from "../src/server/formal-study-store.ts";
import { appendLearnerMilestone, readLearnerEvents } from "../src/server/learner-events.ts";
import { N5StudyService } from "../src/server/n5-study.ts";

const directory = process.argv[2];
assert.ok(directory, "指定正式 N5 教学包目录");
const catalog = readN5TeachingCatalog(directory);
assert.ok(catalog, "正式 N5 教学目录存在");
const course = loadN5StudyCurriculum(catalog, directory);
const materials = readMountedFixedListening(directory);
const db = openDatabase(":memory:");
try {
  let now = new Date("2026-12-03T04:00:00.000Z");
  let katakanaPassed = false;
  const service = new N5StudyService(db, catalog, course, { clock: () => now, katakanaPassed: () => katakanaPassed });
  const listening = new FixedListening(db, catalog, materials, () => now, directory);
  const accounts = new Accounts(db);
  const { userId: user } = accounts.register({
    username: "n5-rehearsal", password: randomUUID(), inviteCode: accounts.createInvite(),
  });
  accounts.saveProfile(user, { minutes: 20, goals: ["jlpt"], domains: [] });
  assert.equal(service.view(user).phase, "locked");
  appendLearnerMilestone(db, { userId: user, kind: "exit_passed", targetId: "hiragana-rehearsal", occurredAt: now.toISOString() });
  const core = catalog.starterLessons.filter(({ optional }) => !optional);
  for (const { id } of core.slice(0, -1)) {
    appendLearnerMilestone(db, { userId: user, kind: "starter_completed", targetId: id, occurredAt: now.toISOString() });
  }
  assert.equal(service.view(user).phase, "locked");
  appendLearnerMilestone(db, { userId: user, kind: "starter_completed", targetId: core.at(-1)!.id, occurredAt: now.toISOString() });
  assert.equal(service.view(user).katakanaPending, true);
  assert.equal(service.view(user).progress?.covered, 0);
  assert.ok(listening.view(user).materials.length < materials.length);

  const trace = new ReviewTrace();
  let reviewed = 0;
  let today = 0;
  while (today < 60 && service.view(user).progress?.covered !== course.units.length) {
    if (today === 1) {
      katakanaPassed = true;
      // Keep the daily new-topic limit while giving the exhaustive pass time for due reviews.
      accounts.saveProfile(user, { minutes: 1440, goals: ["jlpt"], domains: [] });
    }
    let state = service.start(user);
    if (today === 0) assert.ok(state.session && state.session.estimatedSeconds <= 1200);
    const estimated = state.session?.estimatedSeconds ?? 0;
    const row = readFormalStudySession(db, user, "N5");
    const plan = row && JSON.parse(row.plan) as {
      steps: { cardId?: string; reviewPreviewItem?: string; grading?: { accepted: string[]; item: string; questionId: string } }[];
    };
    trace.nextSession();
    const taught = new Set<string>();
    const practiced = new Set<string>();
    const reviewTimes = new Map(service.reviewCandidates(user).map(({ question }) => [question.id, question.estimatedSeconds]));
    while (state.session) {
      const { id, completed, step } = state.session;
      assert.ok(plan);
      const { cardId, grading, reviewPreviewItem } = plan.steps[completed];
      if (step.reviewPreview) {
        assert.ok(reviewPreviewItem);
        trace.preview(reviewPreviewItem);
      } else if (step.kind === "learn") {
        assert.ok(cardId && !taught.has(cardId), "新学词卡应当只展示一次");
        taught.add(cardId);
      }
      const answer = grading?.accepted[0];
      if (step.question) {
        assert.ok(answer, "服务端可为当前题独立判分");
        const attemptId = randomUUID();
        if (step.kind === "review") {
          reviewed++;
          assert.ok(grading);
          trace.answer(step.question.id + ":" + attemptId, grading.item, reviewTimes.get(grading.questionId)!);
        } else {
          assert.ok(grading && taught.has(grading.item), "新学练习须在对应教学卡后");
          assert.ok(!practiced.has(grading.questionId), "间隔练习不能重复投放同一道题");
          practiced.add(grading.questionId);
        }
        const graded = service.answer(user, { attemptId, sessionId: id, questionId: step.question.id, answer, elapsedMs: 713 });
        assert.equal(graded.session?.step.feedback?.correct, true);
      }
      state = service.next(user, { sessionId: id, stepId: step.id });
    }
    assert.ok(trace.seconds <= estimated, "复习题和提示卡耗时超过整份计划");
    assert.equal(trace.seconds + (taught.size + practiced.size) * 12, estimated, "新学巩固计入原日课预算");
    console.log(`Day ${today + 1}: ${state.progress?.covered}/${course.units.length} independent units verified`);
    now = new Date(now.getTime() + 86_400_000);
    today++;
  }

  const completion = service.view(user);
  assert.equal(completion.progress?.covered, course.units.length, "全部知识点均包含真实作答事件");
  assert.equal(completion.resources?.length, 36, "概念与数量资料全部随学习进展可查");
  assert.ok(reviewed > 0, "跨天主动回忆触发复习");
  const events = readLearnerEvents(db, user).filter((event) => event.kind === "attempt");
  trace.verify(events);
  assert.ok(events.every(event => (event.reviewDue || event.strength === "strong") && event.correct && event.responseMs === 713));
  const unlocked = listening.view(user).materials;
  assert.equal(unlocked.length, materials.length, "所有固定听读能被自然作答解锁");
  let listeningChecks = 0;
  for (const { id, version, hasExercises } of unlocked) {
    assert.ok(hasExercises);
    assert.equal(listening.reveal(user, id, version), null, "播放前不可查阅正文");
    const audio = await listening.audio(user, id, version);
    assert.ok(audio?.byteLength, `播放已审录音 ${id}`);
    assert.ok(listening.record(user, id, version));
    listeningChecks += listening.reveal(user, id, version)?.exercises?.length ?? 0;
  }
  assert.equal(listeningChecks, 36);
  assert.equal(db.prepare("PRAGMA quick_check").get()?.quick_check, "ok");
  console.log(JSON.stringify({ verified: completion.progress.covered, resources: completion.resources.length,
    listening: unlocked.length, listeningChecks, reviewed, guided: trace.guided, attempts: events.length }));
} finally {
  db.close();
}
