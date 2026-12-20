import assert from "node:assert/strict";
import { test } from "node:test";
import { loadContent } from "../src/content/load.ts";
import type { N5StudyUnit } from "../src/content/n5-study-curriculum.ts";
import type { N4Lesson } from "../src/domain/n4-study.ts";
import { openDatabase } from "../src/server/database.ts";
import { CourseStudyService } from "../src/server/formal-lesson-study.ts";
import { readFormalStudySession, saveFormalStudySession } from "../src/server/formal-study-store.ts";
import { N5StudyService } from "../src/server/n5-study.ts";
import { spaceWordPractice } from "../src/server/study-groups.ts";

const user = "learner";
const clock = () => new Date("2026-12-20T02:00:00Z");

function fixture(minutes: number) {
  const db = openDatabase(":memory:");
  db.exec("INSERT INTO account_users (id, username, username_key, password_salt, password_hash) VALUES ('learner','learner','learner','fixture','fixture')");
  db.prepare("INSERT INTO account_profiles (user_id, goals, minutes, domains) VALUES ('learner','[]',?,'[]')").run(minutes);
  return db;
}

function longLesson(): N4Lesson {
  const cards = Array.from({ length: 12 }, (_, index) => ({
    id: "card-" + index, kind: "vocabulary" as const, title: "言葉", explanation: "词语", examples: [],
  }));
  return { id: "long", title: "词汇", cards, questions: cards.flatMap(({ id }) => [
    { id: id + "-listen", cardId: id, item: id, dimension: "听辨", kind: "text", prompt: "听写", accepted: ["ことば"], feedback: "正确" },
    { id: id + "-read", cardId: id, item: id, dimension: "读音", kind: "reading", prompt: "读音", accepted: ["ことば"], feedback: "正确" },
  ]) };
}

test("分课新学把早先练过的词留一题在后组巩固，原有题量、预算和重进顺序不变", () => {
  using db = fixture(30);
  const lesson = longLesson();
  const course = { version: "r1", modules: [{ id: "m", title: "词汇", lessons: [lesson] }] };
  const open = () => new CourseStudyService(db, "N4", course, { clock });
  const state = open().start(user, lesson.id);
  const saved = readFormalStudySession(db, user, "N4")!;
  const { steps, dailyStop } = JSON.parse(saved.plan) as {
    steps: { card?: { id: string }; question?: { id: string; cardId: string } }[]; dailyStop: number;
  };
  assert.equal(dailyStop, 36);
  assert.deepEqual(steps.flatMap(({ card }) => card?.id ?? []), lesson.cards.map(({ id }) => id));
  assert.deepEqual(steps.flatMap(({ question }) => question?.id ?? []).sort(), lesson.questions.map(({ id }) => id).sort());
  const delayed = steps.at(-1)!.question!;
  assert.ok(lesson.cards.slice(0, 6).some(({ id }) => id === delayed.cardId));
  assert.equal(delayed.id, delayed.cardId + "-read");
  const first = steps.findIndex(({ question }) => question?.cardId === delayed.cardId);
  const gap = steps.slice(first + 1, -1).reduce((sum, s) => sum + (s.card ? 12 : 30), 0);
  assert.ok(gap >= 420 && gap <= 780);
  assert.equal(db.prepare("SELECT json_extract(plan, '$.usedSeconds') AS seconds FROM formal_study_daily_plans").get()?.seconds, 864);
  assert.deepEqual(open().start(user, lesson.id), state);
  assert.equal(readFormalStudySession(db, user, "N4")!.plan, saved.plan);
});

test("N5 完整新学日课在已有练习里留出短时巩固，不增加复习步骤或重复名额", () => {
  using db = fixture(40);
  const units = Array.from({ length: 20 }, (_, i): N5StudyUnit => ({
    id: "word-" + i, type: "word", title: "言葉", explanation: "词语", examples: [], prerequisites: [],
    questions: (["听辨", "读音"] as const).map((dimension) => ({
      dimension, kind: "input", prompt: dimension, answerMode: "kana", accepted: ["ことば"],
    })),
  }));
  const service = new N5StudyService(db, loadContent(), { units, resources: [] }, { clock, eligible: () => true });
  const { session } = service.start(user);
  assert.equal(session?.total, 60);
  assert.equal(session?.estimatedSeconds, 720);
  const { steps } = JSON.parse(readFormalStudySession(db, user, "N5")!.plan) as {
    steps: { step: { kind: string }; grading?: { item: string; questionId: string; dimension: string } }[];
  };
  assert.ok(steps.every(({ step }) => step.kind !== "review"));
  assert.equal(new Set(steps.flatMap(({ grading }) => grading?.questionId ?? [])).size, 40);
  const delayed = steps.at(-1)!.grading!;
  assert.equal(delayed.dimension, "读音");
  assert.ok(units.slice(0, 5).some(({ id }) => delayed.item === id));
  assert.equal(db.prepare("SELECT new_targets FROM formal_study_allocations").get()?.new_targets, 20);
});

test("只在当日连续词汇段内调序，不使同词相邻，不移动听辨、填空或唯一的练习", () => {
  const original = ["a", "b", "c", "a1", "b1", "a2", "c1", "d", "e", "d1", "e1"];
  function arrange({ start = 0, end = original.length, stop = "", protect = false, shared = "" } = {}) {
    const steps = [...original];
    spaceWordPractice(steps, (step) => step === stop ? undefined : {
      cardId: step[0], seconds: 120, canDelay: !protect,
      question: step.length === 1 ? undefined :
        { item: shared.includes(step[0]) ? "shared" : step[0], dimension: "读音" },
    }, start, end);
    return steps;
  }
  assert.equal(arrange().at(-1), "a2");
  assert.deepEqual(arrange({ stop: "c1" }), original);
  assert.deepEqual(arrange({ start: 1 }), original);
  assert.deepEqual(arrange({ end: 9 }), original);
  assert.deepEqual(arrange({ protect: true }), original);
  assert.deepEqual(arrange({ shared: "ae" }), original);
  assert.deepEqual(arrange({ shared: "bc" }), original);
});

test("旧长课跨日续做保留原有题序", () => {
  using db = fixture(30);
  const lesson = longLesson();
  const course = { version: "r1", modules: [{ id: "m", title: "词汇", lessons: [lesson] }] };
  const steps = [0, 6].flatMap((start) => [
    ...lesson.cards.slice(start, start + 6).map((card) => ({ kind: "card", id: card.id, card })),
    ...["听辨", "读音"].flatMap((dim) => lesson.questions.slice(start * 2, (start + 6) * 2)
      .filter(({ dimension }) => dimension === dim).map((question) => ({ kind: "question", id: question.id, question }))),
  ]);
  const plan = { mode: "lesson", version: "r1", title: lesson.title, lessonId: lesson.id, dailyStop: 1, steps };
  saveFormalStudySession(db, user, "N4", { id: "old", day: "2026-12-19", cursor: 1, feedback: null, plan: JSON.stringify(plan) });
  const session = new CourseStudyService(db, "N4", course, { clock }).start(user, lesson.id).session!;
  assert.equal(session.id, "old");
  assert.equal(session.cursor, 1);
  assert.deepEqual(JSON.parse(readFormalStudySession(db, user, "N4")!.plan).steps, steps);
});
