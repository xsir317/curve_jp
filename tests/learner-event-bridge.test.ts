import assert from "node:assert/strict";
import { test } from "node:test";
import { loadContent } from "../src/content/load.ts";
import { openDatabase } from "../src/server/database.ts";
import { appendLearnerAttempt, appendLearnerMilestone, appendStarterConceptEvent, appendStarterEvidenceEvent,
  readLearnerEvents } from "../src/server/learner-events.ts";
import { StarterReplay } from "../src/server/starter-replay.ts";
import { StarterStudy } from "../src/server/starter-study.ts";
import { openDatabaseWithStudyBridge } from "./fixtures/study-bridge.ts";

const userId = "learner";
const occurredAt = "2026-12-05T03:00:00Z";
const attempt = {
  userId, source: "kana", attemptId: "kana-answer", occurredAt, responseMs: 650, correct: false,
  reviewDue: true, kana: { sessionId: "kana-exit", questionKind: "exit" }, audioVersions: ["voice-revision"],
  submission: { kind: "typed", value: "  ぜ  " },
} as const;

for (const legacyTablePresent of [true, false]) {
  test(`假名和起步课流程只写公共日志（旧日志表${legacyTablePresent ? "存在" : "已归档"}）`, () => {
    using database = legacyTablePresent ? openDatabaseWithStudyBridge(":memory:") : openDatabase(":memory:");
    if (legacyTablePresent) database.exec("DROP TRIGGER mirror_legacy_learner_event");
    else {
      assert.equal(database.prepare("PRAGMA user_version").get()?.user_version, 17);
      assert.equal(database.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'learner_event_log'").get(), undefined);
    }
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
    const originalLedger = legacyTablePresent ? "learner_event_log" : "retired_learner_event_log";
    assert.equal(database.prepare(`SELECT count(*) AS total FROM ${originalLedger}`).get()?.total, 0);
  });
}
