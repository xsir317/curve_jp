import assert from "node:assert/strict";
import { test } from "node:test";
import { loadContent } from "../src/content/load.ts";
import { openDatabase } from "../src/server/database.ts";
import { appendLearnerAttempt, appendLearnerMilestone, appendStarterConceptEvent, appendStarterEvidenceEvent,
  readLearnerEvents } from "../src/server/learner-events.ts";
import { StarterReplay } from "../src/server/starter-replay.ts";
import { StarterStudy } from "../src/server/starter-study.ts";

const userId = "learner";
const occurredAt = "2026-12-05T03:00:00Z";
const attempt = {
  userId, source: "kana", attemptId: "kana-answer", occurredAt, responseMs: 650, correct: false,
  reviewDue: true, kana: { sessionId: "kana-exit", questionKind: "exit" }, audioVersions: ["voice-revision"],
  submission: { kind: "typed", value: "  ぜ  " },
} as const;

for (const legacyEnabled of [true, false]) {
  test(`无镜像触发器时假名和起步课流程直接写公共日志（兼容写入${legacyEnabled ? "开启" : "关闭"}）`, () => {
    using database = openDatabase(":memory:");
    database.exec("DROP TRIGGER IF EXISTS mirror_legacy_learner_event");
    if (legacyEnabled) database.exec("PRAGMA user_version = 15");
    else database.exec("PRAGMA user_version = 16; DROP TABLE IF EXISTS learner_event_log");
    database.prepare(`INSERT INTO learning_sessions (id, user_id, day, mode, steps_json, step_count, kana_script)
      VALUES ('kana-exit', ?, '2026-12-05', 'exit', '[]', 0, 'katakana')`).run(userId);

    assert.equal(appendLearnerAttempt(database, { ...attempt, audioVersions: [...attempt.audioVersions] }), true);
    assert.equal(appendLearnerAttempt(database, { ...attempt, audioVersions: [...attempt.audioVersions],
      submission: { kind: "typed", value: "重试文本" } }), false);
    appendLearnerMilestone(database, { userId, kind: "exit_passed", targetId: "kana-exit", occurredAt });
    appendLearnerMilestone(database, { userId, kind: "starter_completed", targetId: "starter.02", occurredAt });
    appendStarterConceptEvent(database, userId, "concept:particles:check:first", occurredAt);
    appendStarterConceptEvent(database, userId, "concept:particles:read", occurredAt,
      { user: userId, ts: occurredAt, kind: "concept_read", concept: "particles" });
    appendStarterEvidenceEvent(database, "starter:word-hint", {
      user: userId, ts: occurredAt, item: "w.水.1", dim: "读音", outcome: "hint", evidence: "strong", modality: "typed",
    }, "starter.01");

    const catalog = loadContent();
    const clock = () => new Date(occurredAt);
    const starter = new StarterStudy(database, catalog, clock);
    const replay = new StarterReplay(database, catalog, clock);
    const lesson = starter.act(userId, true, { action: "start" }).lesson!;
    assert.equal(lesson.step.kind, "listen");
    replay.record(userId, lesson.id, lesson.step.audio);
    replay.record(userId, lesson.id, lesson.step.audio);
    assert.equal(replay.view(userId).replays.length, 1);

    const rows = readLearnerEvents(database, userId);
    assert.deepEqual(rows.map(({ kind }) => kind), ["attempt", "exit_passed", "starter_completed", "concept_checkpoint",
      "concept_read", "attempt", "starter_dialogue_played"]);
    const [first, exit] = rows;
    assert.equal(first.kind, "attempt");
    assert.deepEqual(first.submission, attempt.submission);
    assert.deepEqual(first.audioVersions, attempt.audioVersions);
    assert.equal(exit.kind, "exit_passed");
    assert.equal(exit.script, "katakana");
    if (legacyEnabled) {
      const legacyAttempts = database.prepare("SELECT target_id FROM learner_event_log ORDER BY seq").all();
      assert.equal(legacyAttempts.length, rows.length);
      assert.equal(database.prepare("SELECT changes() AS changes").get()?.changes, 0);
    }
  });
}

test("兼容镜像写入中途失败时回滚首条事件，旧版重试无法覆盖原始错答", () => {
  using database = openDatabase(":memory:");
  database.exec(`PRAGMA user_version = 15;
    CREATE TRIGGER reject_test_mirror BEFORE INSERT ON learner_event_log BEGIN
      SELECT RAISE(ABORT, 'test mirror rejection');
    END`);
  assert.throws(() => appendLearnerAttempt(database, { ...attempt, audioVersions: [...attempt.audioVersions] }), /test mirror rejection/u);
  assert.deepEqual(readLearnerEvents(database, userId), []);

  database.exec("DROP TRIGGER reject_test_mirror");
  assert.equal(appendLearnerAttempt(database, { ...attempt, audioVersions: [...attempt.audioVersions] }), true);
  const retried = database.prepare(`INSERT INTO learner_event_log (user_id, kind, source, target_id, occurred_at, correct)
    VALUES (?, 'attempt', 'kana', ?, ?, 1) ON CONFLICT(user_id, kind, source, target_id) DO NOTHING`)
    .run(userId, attempt.attemptId, occurredAt);
  assert.equal(retried.changes, 0);
  const [first] = readLearnerEvents(database, userId);
  assert.equal(first.kind, "attempt");
  assert.deepEqual(first.submission, attempt.submission);
  assert.equal(first.correct, false);
});
