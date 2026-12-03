import assert from "node:assert/strict";
import { test } from "node:test";
import type { N5StudyUnit } from "../src/content/n5-study-curriculum.ts";
import { loadContent } from "../src/content/load.ts";
import { openDatabase } from "../src/server/database.ts";
import { readLearnerEvents } from "../src/server/learner-events.ts";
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
    const review = course().start("learner").session!;
    assert.equal(review.step.kind, "review");
    s.answer("learner", { sessionId: review.id, questionId: review.step.question!.id, attemptId: "review", answer: "あたたかい", elapsedMs: 800 });
    const state = s.next("learner", { sessionId: review.id, stepId: review.step.id });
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
    assert.equal(secondDay.step.kind, "review");
    assert.equal(secondDay.total, 3);
  } finally {
    db.close();
  }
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
