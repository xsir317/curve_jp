import assert from "node:assert/strict";
import test from "node:test";
import { openDatabase } from "../src/server/database.ts";
import { FormalStudySchedule } from "../src/server/formal-study-schedule.ts";
import { readFormalStudyEncounters } from "../src/server/formal-study-store.ts";
import { readLearnerEvents } from "../src/server/learner-events.ts";
import { CourseStudyService } from "../src/server/n4-study.ts";
import { advancedCourseFixture } from "./fixtures/formal-study-courses.ts";

test("N2 和 N1 样课借用同一正式学习服务、日志与复习计划完成学习", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  const learner = "advanced-fixture-learner";
  const levels = ["N2", "N1"] as const;
  const courses = levels.map(advancedCourseFixture);
  let now = new Date("2026-12-05T03:00:00Z");
  const schedule = new FormalStudySchedule(database, (user) => courses.map(({ level, modules }) => {
    const [question] = modules[0].lessons[0].questions;
    const introduced = readFormalStudyEncounters(database, user, level).has(question.cardId);
    return { question, introduced };
  }));
  const services = courses.map((course) => {
    const service = new CourseStudyService(database, course.level, course, { clock: () => now });
    service.useSchedule(schedule);
    return service;
  });

  for (const [index, service] of services.entries()) {
    const source = courses[index].modules[0].lessons[0];
    assert.equal(service.view(learner).phase, "ready");
    const opened = service.start(learner, source.id).session;
    assert.ok(opened?.step.kind === "card");
    assert.equal(opened.step.card.title, source.cards[0].title);
    const exercise = service.next(learner, { sessionId: opened.id, stepId: opened.step.id }).session;
    assert.ok(exercise?.step.kind === "question");
    assert.equal(service.view(learner).session?.id, exercise.id);
    const input = { sessionId: exercise.id, stepId: exercise.step.id, attemptId: `attempt-${index}`, elapsedMs: 700,
      answer: source.questions[0].accepted[0] };
    const result = service.answer(learner, input).session;
    assert.ok(result?.step.kind === "question" && result.step.feedback?.correct);
    assert.deepEqual(service.answer(learner, input).session, result);
    assert.equal(service.next(learner, input).modules[0].lessons[0].status, "done");
  }

  now = new Date("2027-01-05T03:00:00Z");
  assert.equal(schedule.preview(learner, now).due, 2);
  for (const [index, service] of services.entries()) {
    const review = service.review(learner).session;
    assert.equal(review?.mode, "review");
    assert.ok(review?.step.kind === "question");
    assert.equal(review.step.question.prompt, courses[index].modules[0].lessons[0].questions[0].prompt);
    const input = { sessionId: review.id, stepId: review.step.id, attemptId: `review-${index}`, elapsedMs: 500,
      answer: courses[index].modules[0].lessons[0].questions[0].accepted[0] };
    service.answer(learner, input);
    service.next(learner, input);
  }
  assert.equal(schedule.preview(learner, now).due, 0);

  const events = readLearnerEvents(database, learner);
  for (const { level, version } of courses) {
    const expectedSource = `${level.toLowerCase()}-study`;
    assert.deepEqual(events.filter(({ source }) => source === expectedSource).map(({ kind }) => kind), [
      "study_card_encountered", "attempt", "study_lesson_completed", "attempt",
    ]);
    const attempts = events.filter((event) => event.kind === "attempt").filter(({ source }) => source === expectedSource);
    assert.deepEqual(attempts.map((event) => [event.level, event.contentVersion, event.reviewDue]), [[level, version, false], [level, version, true]]);
  }
  assert.deepEqual(database.prepare("SELECT scope FROM formal_study_sessions WHERE scope IN ('N1', 'N2') ORDER BY scope").all()
    .map(({ scope }) => scope), ["N1", "N2"]);
  assert.equal(database.prepare("SELECT 1 FROM sqlite_schema WHERE name LIKE 'n1_study_%' OR name LIKE 'n2_study_%'").get(), undefined);
});
