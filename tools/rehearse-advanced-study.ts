import assert from "node:assert/strict";
import { ReviewTrace } from "./study-rehearsal.ts";
import { randomUUID } from "node:crypto";
import { openDatabase } from "../src/server/database.ts";
import { advancedStudyLevels, loadAdvancedCourses } from "../src/content/advanced-course.ts";
import { Accounts } from "../src/server/accounts.ts";
import { CourseStudyService } from "../src/server/formal-lesson-study.ts";
import { FormalStudySchedule } from "../src/server/formal-study-schedule.ts";
import { formalStudyRemaining } from "../src/server/formal-study-quota.ts";
import { readLearnerEvents } from "../src/server/learner-events.ts";
import { isAdvancedElectiveCard, type FormalStudyQuestion } from "../src/domain/formal-study.ts";
import type { N4StudyState } from "../src/domain/n4-study-session.ts";

const file = process.argv[2];
assert.ok(file, "请传入已构建的 N2／N1 SQLite 内容库路径。");
const courses = loadAdvancedCourses(file);
const database = openDatabase(":memory:");
const accounts = new Accounts(database);
let now = new Date("2026-12-06T02:00:00Z");
const clock = () => now;
const nextDay = () => { now = new Date(now.getTime() + 86_400_000); };

const register = (username: string, minutes: number) => {
  const learner = accounts.register({ username, password: randomUUID(), inviteCode: accounts.createInvite() });
  accounts.saveProfile(learner.userId, { goals: ["jlpt"], minutes, domains: [], startingLevel: "N1", supplementalLevels: ["N2"] });
  return learner.userId;
};

const enableElectives = (user: string, includeAdvancedElectives: boolean) =>
  accounts.saveProfile(user, { goals: ["jlpt"], minutes: 1440, domains: [], startingLevel: "N1", supplementalLevels: ["N2"], includeAdvancedElectives });

function createServices(includeDueReview = true, courseSet = courses) {
  const n2 = new CourseStudyService(database, "N2", courseSet.N2, { clock });
  const n1 = new CourseStudyService(database, "N1", courseSet.N1, { clock });
  const review = new CourseStudyService(database, "review", undefined, { clock });
  const schedule = new FormalStudySchedule(database, (user) => includeDueReview
    ? [n2, n1].flatMap((service) => service.reviewCandidates(user)) : []);
  for (const service of [n2, n1, review]) service.useSchedule(schedule);
  return { N2: n2, N1: n1, review };
}

function advance(service: CourseStudyService, user: string, initial: N4StudyState,
  questions: Map<string, FormalStudyQuestion>, trace?: ReviewTrace) {
  let state = initial;
  const seen = new Set<string>();
  while (state.session) {
    const { id: sessionId, step } = state.session;
    const position = { sessionId, stepId: step.id };
    if (step.kind === "card" && trace) {
      assert.ok(step.reviewPreview);
      trace.preview(step.card.id);
    }
    if (step.kind === "question") {
      const question = questions.get(step.question.id);
      assert.ok(question, `内容库缺少对应题目 ${step.question.id}`);
      assert.ok(!seen.has(question.id), `同一课内题目重复：${question.id}`);
      seen.add(question.id);
      const answer = question.accepted.at(-1);
      assert.ok(answer, `不存在可接受答案：${question.id}`);
      if (question.kind === "choice") assert.ok(step.question.options?.includes(answer), `选项缺少正答：${question.id}`);
      const input = { ...position, answer, attemptId: randomUUID(), elapsedMs: 300 };
      trace?.answer(step.id + ":" + input.attemptId, question.cardId, question.estimatedSeconds);
      const feedback = service.answer(user, input).session?.step;
      assert.ok(feedback?.kind === "question" && feedback.feedback?.correct, `已审答案未通过：${question.id} ${answer}`);
    }
    state = service.next(user, position);
  }
  return { state, seen };
}

try {
  // Keep the exhaustive question sweep independent of the simulated learner's accumulated reviews.
  // The review and quota scenarios below each use a separate learner and the actual review schedule.
  const sweep = createServices(false);
  const learner = register("advanced-full-rehearsal", 1440);
  const counts = [];
  const questions = new Map<string, FormalStudyQuestion>();
  for (const level of advancedStudyLevels) {
    const course = courses[level];
    const sourceLessons = new Map(course.modules.flatMap(({ lessons }) => lessons.map((lesson) => [lesson.id, lesson])));
    const service = sweep[level];
    enableElectives(learner, false);
    const core = service.view(learner).modules;
    assert.ok(core.every(({ elective }) => !elective));
    enableElectives(learner, true);
    const shown = service.view(learner).modules;
    assert.deepEqual(shown.filter(({ elective }) => !elective), core);
    assert.equal(shown[0]?.id, course.modules[0].id, level + " 未开放核心课");
    const lessons = shown.flatMap(({ lessons, elective }) => lessons.map(({ id }) => {
      const source = sourceLessons.get(elective ? id.replace(/-elective$/u, "") : id);
      assert.ok(source, `找不到课次来源 ${id}`);
      const cards = source.cards.filter((card) => Boolean(elective) === isAdvancedElectiveCard(card));
      const cardIds = new Set(cards.map((card) => card.id));
      return { id, cards, questions: source.questions.filter(({ cardId }) => cardIds.has(cardId)) };
    }));
    const firstElective = shown.find(({ elective }) => elective)?.lessons[0]?.id;
    const firstNewElective = lessons.find(({ id }) => id.startsWith(`${level}-E`))?.id;
    let answered = 0;
    let newElectiveQuestions = 0;
    for (const lesson of lessons) {
      const lessonQuestions = new Map(lesson.questions.map((question) => [question.id, question]));
      for (const [id, question] of lessonQuestions) {
        assert.ok(!questions.has(id), `题目编号重复：${id}`);
        questions.set(id, question);
      }
      const started = service.start(learner, lesson.id);
      assert.equal(started.session?.lessonId, lesson.id);
      assert.deepEqual(service.view(learner).session, started.session);
      if (lesson.id === firstElective || lesson.id === firstNewElective) {
        assert.ok(service.hasCompletedCurriculum(learner));
        enableElectives(learner, false);
        assert.ok(!service.view(learner).session);
        assert.ok(service.hasCompletedCurriculum(learner));
        enableElectives(learner, true);
        assert.deepEqual(createServices(false)[level].view(learner).session, started.session);
      }
      const { state, seen } = advance(service, learner, started, lessonQuestions);
      assert.deepEqual(seen, new Set(lessonQuestions.keys()), `课次的题目实际投放不全：${lesson.id}`);
      assert.equal(state.modules.flatMap((module) => module.lessons).find(({ id }) => id === lesson.id)?.status, "done");
      answered += seen.size;
      if (lesson.id.startsWith(`${level}-E`)) newElectiveQuestions += seen.size;
      nextDay();
    }
    assert.ok(service.hasCompletedCurriculum(learner));
    const events = readLearnerEvents(database, learner).filter((event) => event.kind === "attempt" && event.level === level);
    assert.equal(events.length, answered);
    assert.ok(events.every((event) => event.kind === "attempt" && event.correct && event.contentVersion === course.version));
    counts.push({ level, modules: course.modules.length, lessons: lessons.length,
      cards: lessons.reduce((count, lesson) => count + lesson.cards.length, 0), questions: answered, newElectiveQuestions,
      version: course.version });
  }

  const services = createServices();
  const reviewLearner = register("advanced-review-rehearsal", 1440);
  for (const level of advancedStudyLevels) {
    const lesson = courses[level].modules[0].lessons[0];
    const service = services[level];
    const remaining = formalStudyRemaining(database, reviewLearner, now);
    const lessonSize = lesson.cards.filter(({ kind }) => kind !== "scene" && kind !== "contrast").length;
    if (lessonSize > remaining) nextDay();
    const allowedBefore = formalStudyRemaining(database, reviewLearner, now);
    const started = service.start(reviewLearner, lesson.id);
    const availableAfter = formalStudyRemaining(database, reviewLearner, now);
    assert.equal(availableAfter, allowedBefore - lessonSize);
    assert.deepEqual(service.start(reviewLearner, lesson.id).session, started.session);
    assert.equal(formalStudyRemaining(database, reviewLearner, now), availableAfter);
    const counterpart = services[level === "N2" ? "N1" : "N2"];
    assert.equal(counterpart.view(reviewLearner).newStudy?.remaining, availableAfter);
    assert.equal(advance(service, reviewLearner, started, questions).seen.size, lesson.questions.length);
  }
  now = new Date(now.getTime() + 30 * 86_400_000);
  const mixed = services.review.review(reviewLearner);
  assert.equal(mixed.session?.mode, "review");
  assert.deepEqual(services.review.view(reviewLearner).session, mixed.session);
  const trace = new ReviewTrace();
  const reviewed = advance(services.review, reviewLearner, mixed, questions, trace).seen;
  trace.verify(readLearnerEvents(database, reviewLearner).filter(event => event.kind === "attempt"));
  const reviewLevels = new Set([...reviewed].map((id) => questions.get(id)?.level));
  assert.deepEqual(reviewLevels, new Set(advancedStudyLevels));
  assert.equal(reviewed.size, new Set([...reviewed].map((id) => {
    const { item, dimension } = questions.get(id)!;
    return JSON.stringify([item, dimension]);
  })).size, "跨级调度不得重复同一知识点维度");

  const resumeLearner = register("advanced-resume-rehearsal", 4);
  const resumeLesson = courses.N2.modules[0].lessons[0];
  const started = services.N2.start(resumeLearner, resumeLesson.id).session;
  assert.ok(started);
  const paused = advance(services.N2, resumeLearner, services.N2.view(resumeLearner), questions).state;
  assert.equal(paused.newStudy?.continuing, true);
  assert.throws(() => services.N2.start(resumeLearner, resumeLesson.id), /明天/u);
  nextDay();
  const replay = createServices().N2.start(resumeLearner, resumeLesson.id).session;
  assert.equal(replay?.id, started.id);
  assert.ok(replay && replay.cursor > started.cursor);
  const baselineFile = process.argv[3];
  if (baselineFile) {
    const oldCourses = loadAdvancedCourses(baselineFile);
    const switchingLearner = register("advanced-upgrade-rehearsal", 1440);
    const initial = createServices(true, oldCourses).N2.start(switchingLearner, oldCourses.N2.modules[0].lessons[0].id);
    assert.ok(initial.session);
    const { id: sessionId, step } = initial.session;
    const upgraded = createServices().N2.next(switchingLearner, { sessionId, stepId: step.id }).session;
    assert.equal(upgraded?.id, sessionId);
    assert.equal(upgraded?.cursor, 1);
    assert.deepEqual(createServices(true, oldCourses).N2.view(switchingLearner).session, upgraded);
  }
  assert.equal(database.prepare("PRAGMA integrity_check").get()?.integrity_check, "ok");
  assert.deepEqual(database.prepare("PRAGMA foreign_key_check").all(), []);
  console.log(JSON.stringify({ counts, crossLevelReviewQuestions: reviewed.size, guided: trace.guided,
    quotaShared: true, nextDayCursor: replay.cursor, ...(baselineFile && { upgradeAndRollback: true }),
    learnerDatabase: "memory" }, null, 2));
} finally {
  database.close();
}
