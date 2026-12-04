import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { N3CourseSchema, N4CourseSchema, type N3Course, type N4Course } from "../src/domain/n4-study.ts";
import { RateLimitError } from "../src/server/access-limits.ts";
import { openDatabase } from "../src/server/database.ts";
import { migrateN5StudySessions } from "../src/server/db-migrations/010-n5-study-sessions.ts";
import { migrateFormalStudyQuota } from "../src/server/db-migrations/013-formal-study-quota.ts";
import { migrateN3Study } from "../src/server/db-migrations/014-n3-study.ts";
import { formalStudyRemaining, reserveFormalStudy } from "../src/server/formal-study-quota.ts";
import { readLearnerEvidence, readLearnerEvents } from "../src/server/learner-events.ts";
import { N3StudyService } from "../src/server/n3-study.ts";
import { N4StudyService } from "../src/server/n4-study.ts";

const learner = "learner";
const sharedItem = "w.確認.1";
const firstDay = new Date("2026-12-04T03:00:00Z");

function textCourse(): N3Course {
  return {
    version: "n3-v1",
    modules: [{ id: "module1", title: "日常沟通", lessons: [{
      id: "lesson1", title: "核对信息",
      cards: [{ id: "card1", kind: "vocabulary", title: "確認", reading: "かくにん", explanation: "确认、核实",
        examples: [], zhTrap: "某些情况下对应中文的核对。", importance: "low", pointIds: [sharedItem] }],
      questions: [{ id: "q1", cardId: "card1", kind: "reading", prompt: "「確認」怎么读？", accepted: ["かくにん"],
        feedback: "確認读作「かくにん」。", item: sharedItem, dimension: "读音" }],
    }] }],
  };
}

function reviewedN4Course(): N4Course {
  const course = textCourse();
  const lesson = course.modules[0].lessons[0];
  const { zhTrap: _zhTrap, importance: _importance, ...card } = lesson.cards[0];
  return { version: "n4-v1", modules: [{ ...course.modules[0], lessons: [{ ...lesson, cards: [{
    ...card, examples: [{ text: "数字を確認します。", reading: "すうじをかくにんします。", meaning: "核对数字。" }],
  }] }] }] };
}

test("N3 文字课程支持简卡和词义提醒，只在词卡允许省略例句", () => {
  const course = textCourse();
  assert.deepEqual(N3CourseSchema.parse(course), course);
  assert.equal(N4CourseSchema.safeParse(course).success, false);
  assert.equal(N4CourseSchema.safeParse(reviewedN4Course()).success, true);

  const card = course.modules[0].lessons[0].cards[0];
  card.kind = "grammar";
  assert.equal(N3CourseSchema.safeParse(course).success, false);
  card.examples.push({ text: "確認します。", reading: "かくにんします。", meaning: "确认。" });
  assert.equal(N3CourseSchema.safeParse(course).success, true);
});

test("N3 文字课程拒绝录音引用及听辨维度", () => {
  const course = textCourse();
  const lesson = course.modules[0].lessons[0];
  const card = lesson.cards[0];
  const question = lesson.questions[0];
  for (const testCourse of [
    { ...course, audio: {} },
    { ...course, modules: [{ ...course.modules[0], lessons: [{ ...lesson, cards: [{ ...card, audio: "n3.word" }] }] }] },
    { ...course, modules: [{ ...course.modules[0], lessons: [{ ...lesson, cards: [{ ...card, examples: [{
      text: "確認します。", reading: "かくにんします。", meaning: "确认。", audio: "n3.example",
    }] }] }] }] },
    { ...course, modules: [{ ...course.modules[0], lessons: [{ ...lesson, questions: [{ ...question, audio: "n3.question" }] }] }] },
    { ...course, modules: [{ ...course.modules[0], lessons: [{ ...lesson, questions: [{
      ...question, audioClips: [{ audio: "n3.clip" }],
    }] }] }] },
    { ...course, modules: [{ ...course.modules[0], lessons: [{ ...lesson, questions: [{ ...question, dimension: "听辨" }] }] }] },
  ]) {
    assert.equal(N3CourseSchema.safeParse(testCourse).success, false);
  }
});

test("N3 和 N4 分别保存进度，对同一知识点复用复习证据并共用日额度", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  let now = firstDay;
  const clock = () => now;
  const n4 = new N4StudyService(database, reviewedN4Course(), { clock });
  const n3 = () => new N3StudyService(database, textCourse(), { clock });

  const n4Start = n4.start(learner, "lesson1").session!;
  const n3Start = n3().start(learner, "lesson1").session!;
  assert.notEqual(n4Start.id, n3Start.id);
  assert.equal(n3().start(learner, "lesson1").session?.id, n3Start.id);
  assert.equal(n4.view(learner).session?.id, n4Start.id);
  assert.equal(formalStudyRemaining(database, learner, now), 38);
  assert.equal(n3Start.step.kind, "card");
  assert.equal(n3Start.step.card.zhTrap, "某些情况下对应中文的核对。");
  assert.equal(Object.hasOwn(n3Start.step.card, "audio"), false);
  assert.equal(n3().audioReference(learner, `${n3Start.step.id}-card`), null);

  const n4Question = n4.next(learner, { sessionId: n4Start.id, stepId: n4Start.step.id }).session!;
  const n4Answer = { sessionId: n4Question.id, stepId: n4Question.step.id, attemptId: "n4-pass", elapsedMs: 250, answer: "かくにん" };
  n4.answer(learner, n4Answer);
  assert.equal(n4.next(learner, n4Answer).modules[0].lessons[0].status, "done");
  assert.equal(n3().view(learner).modules[0].lessons[0].status, "active");

  const n3Question = n3().next(learner, { sessionId: n3Start.id, stepId: n3Start.step.id }).session!;
  const n3Answer = { sessionId: n3Question.id, stepId: n3Question.step.id, attemptId: "n3-fail", elapsedMs: 400, answer: "かくねん" };
  assert.doesNotThrow(() => n3().answer(learner, n3Answer));
  n3().answer(learner, n3Answer);
  n3().reveal(learner, n3Answer);
  assert.equal(n3().next(learner, n3Answer).modules[0].lessons[0].status, "done");
  assert.deepEqual(readLearnerEvents(database, learner).map(({ source }) => source), ["n4-study", "n3-study"]);
  assert.deepEqual(readLearnerEvidence(database, learner).flatMap((entry) => "outcome" in entry ? [[entry.item, entry.dim]] : []),
    [[sharedItem, "读音"], [sharedItem, "读音"]]);

  now = new Date(firstDay.getTime() + 86_400_000);
  assert.equal(n4.view(learner).due, 1);
  assert.equal(n3().view(learner).due, 1);
  const review = n3().review(learner).session!;
  const reviewAnswer = { sessionId: review.id, stepId: review.step.id, attemptId: "n3-review", elapsedMs: 300, answer: "kakunin" };
  n3().answer(learner, reviewAnswer);
  n3().next(learner, reviewAnswer);
  assert.equal(n4.view(learner).due, 0);
  assert.equal(formalStudyRemaining(database, learner, now), 40);
});

test("N3 升级保留已有 N5/N4 额度记录和索引，并接纳同一天的 N3 预留", (context) => {
  const database = new DatabaseSync(":memory:");
  context.after(() => database.close());
  migrateN5StudySessions(database);
  migrateFormalStudyQuota(database);
  reserveFormalStudy(database, { user: learner, now: firstDay, level: "N5", sessionId: "n5-before-upgrade", count: 20 });
  reserveFormalStudy(database, { user: learner, now: firstDay, level: "N4", sessionId: "n4-before-upgrade", count: 10 });
  migrateN3Study(database);
  assert.ok(database.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'formal_study_allocations_user_day'").get());
  assert.equal(formalStudyRemaining(database, learner, firstDay), 10);
  const request = { user: learner, now: firstDay, level: "N3" as const, sessionId: "n3-after-upgrade", count: 10 };
  assert.throws(() => reserveFormalStudy(database, { ...request, count: 11 }), RateLimitError);
  reserveFormalStudy(database, request);
  reserveFormalStudy(database, request);
  assert.equal(formalStudyRemaining(database, learner, firstDay), 0);
  assert.deepEqual(database.prepare("SELECT level FROM formal_study_allocations ORDER BY rowid").all().map(({ level }) => level),
    ["N5", "N4", "N3"]);
});
