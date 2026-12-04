import assert from "node:assert/strict";
import { test } from "node:test";
import { loadContent } from "../src/content/load.ts";
import { openDatabase } from "../src/server/database.ts";
import { appendFormalStudyDeclaration, appendLearnerAttempt, appendLearnerMilestone, readLearnerEvents } from "../src/server/learner-events.ts";
import { readTodayLearningActivity } from "../src/server/learning-activity.ts";
import { StarterReview, StarterReviewError } from "../src/server/starter-review.ts";
import { StarterStudy, StarterStudyError } from "../src/server/starter-study.ts";

const catalog = loadContent();
const user = "learner";
const water = "w.水.1";
const tea = "w.お茶.1";
const first = "starter.01";
const second = "starter.02";
const stamp = "2026-12-31T08:00:00.000Z";
const due = "2027-02-28T08:00:00.000Z";
const onlyWater = { ...catalog, starterLessons: catalog.starterLessons.slice(0, 1)
  .map((lesson) => ({ ...lesson, targets: [water], grammarReview: [] })) };

function complete(database: ReturnType<typeof openDatabase>, targetId: string) {
  appendLearnerMilestone(database, { userId: user, kind: "starter_completed", targetId, occurredAt: stamp });
}

test("掌握声明按词生效，不把未验证的维度列入日常复习，两个月后抽查并根据结果续延或恢复", (t) => {
  const database = openDatabase(":memory:");
  t.after(() => database.close());
  let now = new Date(stamp);
  const review = new StarterReview(database, onlyWater, () => now);
  assert.throws(() => review.declare(user, 2, water), StarterReviewError);
  complete(database, first);
  assert.throws(() => review.declare(user, 2, tea), StarterReviewError);
  assert.equal(review.view(user, 2).due, 1);

  const earlier = review.start(user, 2).session?.question;
  assert.ok(earlier);
  const declared = review.declare(user, 2, water);
  assert.equal(declared.nextDue, due);
  assert.equal(declared.state.due, 0);
  assert.equal(declared.state.session?.question, null);
  assert.deepEqual(review.declare(user, 2, water), declared);
  assert.throws(() => review.answer(user, 2, earlier.id, "水", 200), StarterReviewError);
  assert.equal(readLearnerEvents(database, user).filter(({ kind }) => kind === "declare_mastered").length, 1);
  assert.equal(readTodayLearningActivity(database, user, now).answers, 0);

  now = new Date(Date.parse(due) - 1);
  assert.equal(new StarterReview(database, onlyWater, () => now).start(user, 2).session?.question, null);
  now = new Date(due);
  const spotCheck = review.start(user, 2).session?.question;
  assert.ok(spotCheck?.kind === "read");
  assert.equal(spotCheck.prompt, "水");
  const passed = review.answer(user, 2, spotCheck.id, "mizu", 425);
  assert.equal(passed.feedback?.correct, true);
  assert.equal(passed.feedback?.nextDue, "2027-06-28T08:00:00.000Z");
  assert.equal(passed.state.due, 0);

  now = new Date(passed.feedback!.nextDue!);
  const nextCheck = review.start(user, 2).session?.question;
  assert.ok(nextCheck);
  const failed = review.answer(user, 2, nextCheck.id, "", 200);
  assert.equal(failed.feedback?.correct, false);
  assert.equal(failed.state.due, 1);
  assert.ok(failed.state.nextDue && Date.parse(failed.state.nextDue) - now.getTime() < 86_400_000);
  assert.equal(review.start(user, 2).session?.question?.kind, "produce");
});

test("起步课沿用正式课的掌握声明，长期抽查由正式复习安排且不重复声明", (t) => {
  const database = openDatabase(":memory:");
  t.after(() => database.close());
  complete(database, first);
  appendFormalStudyDeclaration(database, { userId: user, item: water, level: "N5", occurredAt: stamp });
  const review = new StarterReview(database, onlyWater, () => new Date(due));
  assert.equal(review.start(user, 2).session?.question, undefined);
  assert.equal(review.declare(user, 2, water).nextDue, due);
  assert.equal(readLearnerEvents(database, user).filter(({ kind }) => kind === "declare_mastered").length, 1);
});

test("课内只对早前教过的对话词提供求助，同篇只记录一次，刷新仍显示，且已声明的词重回复习", (t) => {
  const database = openDatabase(":memory:");
  t.after(() => database.close());
  const now = new Date(stamp);
  const study = new StarterStudy(database, catalog, () => now);
  const review = new StarterReview(database, catalog, () => now);
  complete(database, first);
  complete(database, second);
  review.declare(user, 5, water);
  appendLearnerAttempt(database, {
    userId: user, source: "starter", attemptId: "prior-tea", occurredAt: stamp, correct: true, responseMs: null,
    evidence: { user, item: tea, dim: "读音", outcome: "pass", evidence: "strong", modality: "typed", ts: stamp },
  });

  const listen = study.act(user, true, { action: "start" }).lesson;
  assert.ok(listen);
  const { lesson } = study.act(user, true, { action: "advance", lessonId: listen.id, version: listen.version });
  assert.ok(lesson?.step.kind === "read");
  assert.equal(lesson.step.showLookupNotice, true);
  const waterLine = lesson.step.dialogue[1]!;
  assert.equal(waterLine.lookups?.find(({ id }) => id === water)?.details, undefined);
  assert.deepEqual(waterLine.parts, ["あさは", { itemId: water }, "をのみます。"]);
  assert.equal(waterLine.lookups?.some(({ id }) => id === "w.朝.1"), false);
  assert.ok(lesson.step.words.some(({ reading }) => reading === "あさ"));
  const reveal = { action: "lookup" as const, lessonId: lesson.id, version: lesson.version, itemId: water };
  assert.throws(() => study.act(user, true, { ...reveal, itemId: "w.朝.1" }), StarterStudyError);
  assert.throws(() => study.act(user, true, { ...reveal, itemId: "w.本.1" }), StarterStudyError);

  const shown = study.act(user, true, reveal);
  assert.ok(shown.lesson?.step.kind === "read");
  assert.equal(shown.lesson.version, lesson.version);
  assert.equal(shown.lesson.step.showLookupNotice, false);
  assert.deepEqual(shown.lesson.step.dialogue[1]?.lookups?.find(({ id }) => id === water)?.details, {
    reading: "みず", meaning: "水",
  });
  assert.deepEqual(new StarterStudy(database, catalog, () => now).view(user, true), shown);
  assert.deepEqual(study.act(user, true, reveal), shown);
  assert.equal(readTodayLearningActivity(database, user, now).answers, 1);
  const hints = readLearnerEvents(database, user).filter((event) => event.kind === "attempt" &&
    event.evidence && "outcome" in event.evidence && event.evidence.outcome === "hint");
  assert.equal(hints.length, 1);
  assert.deepEqual(hints[0]?.kind === "attempt" && hints[0].evidence, {
    user, item: water, dim: "读音", outcome: "hint", evidence: "strong", modality: "typed", context: "starter-lookup:starter.03", ts: stamp,
  });
  assert.ok(Date.parse(review.view(user, 5).nextDue!) < Date.parse(due));
});
