import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { loadContent } from "../src/content/load.ts";
import type { N5StudyUnit } from "../src/content/n5-study-curriculum.ts";
import type { N4Card, N4Lesson } from "../src/domain/n4-study.ts";
import { RateLimitError } from "../src/server/access-limits.ts";
import { openDatabase } from "../src/server/database.ts";
import { FormalStudySchedule } from "../src/server/formal-study-schedule.ts";
import { N4StudyService } from "../src/server/n4-study.ts";
import { N5StudyService } from "../src/server/n5-study.ts";

const user = "learner";
const day = "2026-12-04T15:42:00.000Z";
const nextBeijingDay = "2026-12-04T16:00:00.000Z";

function n4Lesson(id: string, size: number): N4Lesson {
  const cards: N4Card[] = Array.from({ length: size }, (_, index) => ({
    id: `${id}-card-${index}`, kind: index === 0 ? "grammar" : "vocabulary",
    title: "本", explanation: "书", examples: [],
  }));
  cards.push({ id: `${id}-contrast`, kind: "contrast", title: "辨析", explanation: "复习", examples: [] },
    { id: `${id}-scene`, kind: "scene", title: "场景", explanation: "练习", examples: [] });
  return { id, title: id, cards, questions: [{
    id: `${id}-check`, cardId: cards[0].id, kind: "reading", prompt: "读法", accepted: ["ほん"], feedback: "书",
    item: `${id}-point`, dimension: "读音",
  }] };
}

function fixture(now = new Date(day)) {
  const db = openDatabase(":memory:");
  db.exec(`INSERT INTO account_users (id, username, username_key, password_salt, password_hash) VALUES ('learner','learner','learner','fixture','fixture');
    INSERT INTO account_profiles (user_id, goals, minutes, domains) VALUES ('learner','[]',80,'[]');`);
  const clock = () => now;
  const units: N5StudyUnit[] = Array.from({ length: 60 }, (_, index) => ({
    id: `word.${index}`, type: "word", title: "本", explanation: "书", examples: [], prerequisites: [],
    questions: [{ kind: "input", dimension: "读音", prompt: "读法", accepted: ["ほん"], answerMode: "kana" }],
  }));
  const n5 = new N5StudyService(db, loadContent(), { units, resources: [] }, { clock, eligible: () => true });
  const n4 = new N4StudyService(db, { version: "test", modules: [{
    id: "module", title: "课程", lessons: [n4Lesson("one", 16), n4Lesson("two", 18)],
  }] }, { clock });
  // Match getFormalStudyServices: the first reservation sees both levels.
  const schedule = new FormalStudySchedule(db, (id) => [...n5.reviewCandidates(id), ...n4.reviewCandidates(id)]);
  n5.useSchedule(schedule);
  n4.useSchedule(schedule);
  return { db, n4, n5, atNextDay: () => { now = new Date(nextBeijingDay); } };
}

function finishN4(n4: N4StudyService) {
  let state = n4.view(user);
  while (state.session) {
    const { id: sessionId, step } = state.session;
    const request = { sessionId, stepId: step.id };
    if (step.kind === "question") {
      const result = n4.answer(user, { ...request, attemptId: randomUUID(), answer: "ほん", elapsedMs: 150 });
      assert.ok(result.session?.step.kind === "question" && result.session.step.feedback?.correct);
    }
    state = n4.next(user, request);
  }
}

test("N4 新课和 N5 当日新学共用 40 项，反复开课及跨日续做只记一次", (context) => {
  const { db, n4, n5, atNextDay } = fixture();
  context.after(() => db.close());
  const first = n4.start(user, "one").session!;
  assert.equal(n4.start(user, "one").session?.id, first.id);
  const daily = n5.start(user).session!;
  assert.equal(daily.total, 24 * 2, "第一课占用 16 个名额，辨析和场景不占名额");
  assert.equal(n5.start(user).session?.id, daily.id);
  finishN4(n4);
  assert.throws(() => n4.start(user, "two"), (error: unknown) => error instanceof RateLimitError && error.retryAfter === 1080);
  atNextDay();
  assert.equal(n5.start(user).session?.id, daily.id, "跨日保留之前安排的断点");
  assert.ok(n4.start(user, "two").session);
});

test("N5 先用完当天新学额度时，N4 复习仍能开始，新课次日开放", (context) => {
  const { db, n4, n5, atNextDay } = fixture(new Date("2026-12-03T16:00:00.000Z"));
  context.after(() => db.close());
  n4.start(user, "one");
  finishN4(n4);
  atNextDay();
  assert.equal(n4.view(user).due, 1);
  assert.equal(n5.start(user).session?.total, 40 * 2);
  assert.equal(n4.view(user).due, 1, "先开 N5 日课保留今天已到期的 N4 复习");
  assert.throws(() => n4.start(user, "two"), RateLimitError);
  assert.equal(n4.review(user).session?.mode, "review");
  finishN4(n4);
  assert.throws(() => n4.start(user, "two"), RateLimitError);
  assert.ok(n4.start("another-user", "one").session, "其他账号的额度独立");
});
