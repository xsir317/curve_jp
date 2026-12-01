import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { catchUpLearnerEvents } from "../src/server/learner-events.ts";
import { ensureLearningActivitySchema, readLearningActivity, readTodayLearningActivity } from "../src/server/learning-activity.ts";

function legacyStudyDatabase() {
  const database = new DatabaseSync(":memory:");
  database.exec(`
    CREATE TABLE learning_sessions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, day TEXT NOT NULL);
    CREATE TABLE learning_answers (
      seq INTEGER PRIMARY KEY, user_id TEXT NOT NULL, session_id TEXT NOT NULL, question_id TEXT NOT NULL,
      evidence_json TEXT, feedback_json TEXT, response_ms INTEGER NOT NULL,
      review_due INTEGER NOT NULL DEFAULT 0, UNIQUE (user_id, question_id)
    );
    INSERT INTO learning_sessions VALUES ('lesson', 'learner', '2026-11-30'), ('other', 'other', '2026-12-02');
  `);
  return database;
}

function practice(user: string, item: string, ts: string) {
  return JSON.stringify({ user, item, ts, dim: "认读", outcome: "fail", evidence: "strong", modality: "typed" });
}

test("旧数据库可重复升级，早期作答保留，证据时间优先于原课次日期", () => {
  const database = legacyStudyDatabase();
  try {
    database.prepare(`
      INSERT INTO learning_answers (user_id, session_id, question_id, evidence_json, feedback_json, response_ms)
      VALUES ('learner', 'lesson', 'explain', NULL, NULL, 0),
        ('learner', 'lesson', 'word', NULL, '{"correct":true}', 600),
        ('learner', 'lesson', 'read', ?, '{"correct":false}', 600)
    `).run(practice("learner", "k.あ", "2026-11-30T16:00:00Z"));
    ensureLearningActivitySchema(database);
    ensureLearningActivitySchema(database);
    catchUpLearnerEvents(database);
    database.prepare(`
      INSERT INTO learning_answers (user_id, session_id, question_id, feedback_json, response_ms, review_due)
      VALUES ('learner', 'lesson', 'after-rollback', '{"correct":true}', 600, 0)
    `).run();
    catchUpLearnerEvents(database);

    const activity = readLearningActivity(database, "learner", new Date("2026-12-01T16:20:00Z"));
    assert.equal(activity.days.length, 365);
    assert.equal(activity.days[0].date, "2025-12-03");
    assert.deepEqual(activity.days.slice(-3), [
      { date: "2026-11-30", newItems: 0, answers: 2, reviews: 0, intensity: 1 },
      { date: "2026-12-01", newItems: 1, answers: 1, reviews: 0, intensity: 1 },
      { date: "2026-12-02", newItems: 0, answers: 0, reviews: 0, intensity: 0 },
    ]);
    assert.deepEqual(activity.today, activity.days.at(-1));
  } finally {
    database.close();
  }
});

test("续学按北京时间归档，新练去重，同题重试只记作答，他人及未来作答不计", () => {
  const database = legacyStudyDatabase();
  try {
    ensureLearningActivitySchema(database);
    const log = database.prepare(`
      INSERT INTO learning_answers (user_id, session_id, question_id, evidence_json, feedback_json, response_ms,
        review_due, submitted_at) VALUES (?, ?, ?, ?, '{"correct":false}', 600, ?, ?)
    `);
    const before = "2026-12-01T15:59:59Z";
    const after = "2026-12-01T16:00:00Z";
    log.run("learner", "lesson", "revisit-old", practice("learner", "k.あ", after), 1, after);
    log.run("learner", "lesson", "before-year", practice("learner", "k.あ", "2025-12-01T20:00:00Z"), 0, null);
    log.run("learner", "lesson", "first-before-midnight", practice("learner", "k.い", before), 0, before);
    log.run("learner", "lesson", "retry", practice("learner", "k.あ", after), 0, after);
    log.run("learner", "lesson", "new-after-midnight", practice("learner", "k.う", after), 0, after);
    log.run("learner", "lesson", "test-without-mastery", null, 0, after);
    log.run("learner", "lesson", "word-without-mastery", null, 0, after);
    log.run("other", "other", "other-user", practice("other", "k.え", after), 1, after);
    log.run("learner", "lesson", "future", practice("learner", "k.お", "2026-12-01T17:00:00Z"), 1, "2026-12-01T17:00:00Z");
    catchUpLearnerEvents(database);

    const when = new Date("2026-12-01T16:20:00Z");
    const { days, today } = readLearningActivity(database, "learner", when);
    assert.deepEqual(days.at(-2), { date: "2026-12-01", newItems: 1, answers: 1, reviews: 0, intensity: 1 });
    assert.deepEqual(today, { date: "2026-12-02", newItems: 1, answers: 5, reviews: 1, intensity: 2 });
    assert.deepEqual(readTodayLearningActivity(database, "learner", when), today);
    assert.equal(days.filter(({ answers }) => answers > 0).length, 2);
    assert.ok(readLearningActivity(database, "new-user", when).days.every(({ intensity }) => intensity === 0));
  } finally {
    database.close();
  }
});
