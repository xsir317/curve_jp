import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { getN3Course } from "../src/content/n3-course.ts";
import type { N3Question } from "../src/domain/n4-study.ts";
import type { N4StudyState } from "../src/domain/n4-study-session.ts";
import { Accounts } from "../src/server/accounts.ts";
import { openDatabase } from "../src/server/database.ts";
import { formalStudyRemaining } from "../src/server/formal-study-quota.ts";
import { FormalStudySchedule } from "../src/server/formal-study-schedule.ts";
import { readLearnerEvents } from "../src/server/learner-events.ts";
import { N3StudyService } from "../src/server/n3-study.ts";
import { buildFullN3Content, buildN3Content, readFullN3Sources, readN3Sources, writeN3CourseDatabase } from "../tools/build-n3-course.ts";

const dayMilliseconds = 86_400_000;

function answerQuestion(service: N3StudyService, user: string, session: NonNullable<N4StudyState["session"]>,
  questions: Map<string, N3Question>) {
  const step = session.step;
  assert.equal(step.kind, "question");
  const expected = questions.get(step.question.id);
  assert.ok(expected, `课程没有题目 ${step.question.id}`);
  assert.equal(step.question.prompt, expected.prompt);
  assert.equal(Object.hasOwn(step.question, "accepted"), false);
  assert.equal(step.question.audio, undefined);
  assert.equal(step.question.audioClips, undefined);
  const attempt = {
    sessionId: session.id, stepId: step.id, attemptId: randomUUID(), answer: expected.accepted[0], elapsedMs: 420,
  };
  const feedback = service.answer(user, attempt).session?.step;
  assert.ok(feedback?.kind === "question" && feedback.feedback?.correct, `题目 ${expected.id} 的参考答案未通过`);
}

test("N3 全量内容导入保留首批的已完成课程和进行中的练习，全部课程可完成并复习", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "curve-n3-curriculum-"));
  const contentPath = join(directory, "content.sqlite");
  const learnerPath = join(directory, "learner.sqlite");
  let database: ReturnType<typeof openDatabase> | undefined;
  context.after(() => {
    database?.close();
    rmSync(directory, { recursive: true, force: true });
  });

  const initial = buildN3Content(readN3Sources());
  const full = buildFullN3Content(readFullN3Sources());
  const contentEnvironment = { NODE_ENV: "development", CURVE_N3_CONTENT_DB: contentPath } satisfies NodeJS.ProcessEnv;
  assert.equal(writeN3CourseDatabase(contentPath, initial.batch), initial.batch.records.length);
  const initialCourse = getN3Course(contentEnvironment);
  assert.ok(initialCourse);
  assert.equal(initialCourse.version, initial.course.version);

  const course = full.course;
  assert.notEqual(course.version, initialCourse.version);
  assert.deepEqual(course.modules.slice(0, initialCourse.modules.length), initialCourse.modules);
  const initialLessons = initialCourse.modules.flatMap(({ lessons }) => lessons);
  const lessons = course.modules.flatMap(({ lessons }) => lessons);
  const authoredQuestions = lessons.flatMap(({ questions }) => questions);
  const questions = new Map(authoredQuestions.map((question) => [question.id, question]));
  assert.equal(initialLessons.length, 34);
  assert.equal(lessons.length, 204);
  assert.equal(questions.size, authoredQuestions.length);

  database = openDatabase(learnerPath);
  // Sync this test's WAL at checkpoints instead of every exercise step.
  database.exec("PRAGMA synchronous = NORMAL;");
  let now = new Date("2026-12-01T02:00:00.000Z");
  const clock = () => now;
  const accounts = new Accounts(database, clock);
  const register = (username: string) => {
    const { userId } = accounts.register({ username, password: "scratch-curriculum-password", inviteCode: accounts.createInvite() });
    accounts.saveProfile(userId, { goals: ["jlpt"], domains: [], minutes: 1440 });
    return userId;
  };
  const learner = register("n3-curriculum-learner");
  const other = register("n3-curriculum-other");
  let service = new N3StudyService(database, initialCourse, { clock });
  // Sweep every authored step independently of the accumulating synthetic review backlog.
  service.useSchedule(new FormalStudySchedule(database, () => []));
  let cardsVisited = 0;
  let kanjiVisited = 0;
  let questionsAnswered = 0;

  for (const [index, lesson] of lessons.entries()) {
    const ready = service.view(learner);
    assert.equal(ready.phase, "ready", lesson.id);
    const currentLessons = index < 2 ? initialLessons : lessons;
    assert.deepEqual(ready.modules.flatMap(({ lessons }) => lessons.map(({ status }) => status)),
      currentLessons.map((_, offset) => offset < index ? "done" : offset === index ? "ready" : "locked"));
    const newItems = lesson.cards.filter(({ kind }) => kind === "vocabulary" || kind === "grammar" || kind === "kanji").length;
    assert.deepEqual(ready.newStudy, { remaining: 40, nextLessonSize: newItems });

    let state = service.start(learner, lesson.id);
    const total = lesson.cards.length + lesson.questions.length;
    const visitedCards = new Set<string>();
    const answeredQuestions = new Set<string>();
    for (let cursor = 0; cursor < total; cursor++) {
      if (index === 1 && answeredQuestions.size === 0 && state.session?.step.kind === "question") {
        const previousSession = state.session;
        assert.equal(previousSession?.step.kind, "question");
        const quota = formalStudyRemaining(database, learner, now);
        assert.equal(writeN3CourseDatabase(contentPath, full.batch), full.batch.records.length);
        const upgraded = getN3Course(contentEnvironment);
        assert.ok(upgraded);
        assert.equal(upgraded.version, course.version);
        service = new N3StudyService(database, upgraded, { clock });
        service.useSchedule(new FormalStudySchedule(database, () => []));
        state = service.start(learner, lesson.id);
        assert.deepEqual(state.session, previousSession);
        assert.deepEqual(state.modules[0].lessons.slice(0, 2).map(({ status }) => status), ["done", "active"]);
        assert.equal(formalStudyRemaining(database, learner, now), quota);
      }
      const session = state.session;
      assert.equal(state.phase, "active", lesson.id);
      assert.ok(session, `${lesson.id} 缺少学习步骤 ${cursor}`);
      assert.equal(session.lessonId, lesson.id);
      assert.equal(session.cursor, cursor);
      assert.equal(session.total, total);
      const step = session.step;
      if (step.kind === "card") {
        visitedCards.add(step.card.id);
        assert.equal(step.card.audio, undefined);
        assert.ok(step.card.examples.every(({ audio }) => audio === undefined));
        if (step.card.kind === "kanji") {
          assert.ok(step.card.examples.length > 0);
          kanjiVisited++;
        }
        cardsVisited++;
      } else {
        answeredQuestions.add(step.question.id);
        answerQuestion(service, learner, session, questions);
        questionsAnswered++;
      }
      state = service.next(learner, { sessionId: session.id, stepId: step.id });
    }
    assert.equal(state.session, undefined);
    assert.deepEqual(visitedCards, new Set(lesson.cards.map(({ id }) => id)));
    assert.deepEqual(answeredQuestions, new Set(lesson.questions.map(({ id }) => id)));
    assert.equal(state.modules.flatMap(({ lessons }) => lessons)[index].status, "done");
    now = new Date(now.getTime() + dayMilliseconds);
  }

  assert.equal(cardsVisited, 2213);
  assert.equal(kanjiVisited, 387);
  assert.equal(questionsAnswered, authoredQuestions.length);
  assert.equal(service.view(other).modules[0].lessons[0].status, "ready");
  assert.equal(readLearnerEvents(database, other).length, 0);
  database.close();
  database = undefined;
  database = openDatabase(learnerPath);
  database.prepare("UPDATE account_profiles SET minutes = 2 WHERE user_id = ?").run(learner);

  const savedCourse = getN3Course(contentEnvironment);
  assert.ok(savedCourse);
  const resumed = new N3StudyService(database, savedCourse, { clock });
  const completed = resumed.view(learner);
  assert.equal(completed.modules.flatMap(({ lessons }) => lessons).filter(({ status }) => status === "done").length, lessons.length);
  assert.ok(completed.due > 0);
  assert.equal(completed.newStudy, undefined);
  let review = resumed.review(learner);
  assert.equal(review.session?.mode, "review");
  const reviewTotal = review.session.total;
  assert.ok(reviewTotal > 0);
  let reviewAnswers = 0;
  for (let cursor = 0; cursor < reviewTotal; cursor++) {
    const session: N4StudyState["session"] = review.session;
    assert.ok(session);
    assert.equal(session.cursor, cursor);
    if (session.step.kind === "question") {
      answerQuestion(resumed, learner, session, questions);
      reviewAnswers++;
    } else {
      assert.equal(session.step.reviewPreview, true);
    }
    review = resumed.next(learner, { sessionId: session.id, stepId: session.step.id });
  }
  assert.equal(review.session, undefined);
  assert.ok(review.due < completed.due);

  const attempts = readLearnerEvents(database, learner).filter((event) => event.kind === "attempt");
  assert.ok(reviewAnswers > 0);
  assert.equal(attempts.length, questionsAnswered + reviewAnswers);
  assert.equal(attempts.filter(({ reviewDue }) => reviewDue).length, reviewAnswers);
  const oldLessons = new Set(lessons.slice(0, 2).map(({ id }) => id));
  assert.ok(attempts.every(({ source, lessonId, contentVersion, audioVersions, correct }) =>
    source === "n3-study" && contentVersion === (lessonId && oldLessons.has(lessonId) ? initialCourse.version : course.version) &&
    !audioVersions.length && correct));
});
