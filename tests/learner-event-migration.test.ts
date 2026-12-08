import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { openDatabase } from "../src/server/database.ts";
import { migrateAccounts } from "../src/server/db-migrations/001-accounts.ts";
import { migrateStudy } from "../src/server/db-migrations/002-study.ts";
import { migrateStudyVersions } from "../src/server/db-migrations/003-study-versions.ts";
import { migrateStarterWordCheckpoints } from "../src/server/db-migrations/004-starter-word-checkpoints.ts";
import { migrateStarterReviewSessions } from "../src/server/db-migrations/005-starter-review-sessions.ts";
import { migrateKanaScript } from "../src/server/db-migrations/006-kana-script.ts";
import { migrateRegularMaterials } from "../src/server/db-migrations/007-regular-materials.ts";
import {
  appendLearnerAttempt, appendLearnerMilestone, appendRegularLearnerEvent, appendStarterConceptEvent, appendStarterEvidenceEvent,
  readKanaExitTargets, readLearnerEvidence, readLearnerEvents, starterAttemptId,
} from "../src/server/learner-events.ts";
import { openDatabaseWithStudyBridge } from "./fixtures/study-bridge.ts";

test("启动迁移一次性建立各业务表及索引，无需先构造业务服务", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  assert.equal(database.prepare("PRAGMA user_version").get()?.user_version, 20);
  const tables = database.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name").all();
  assert.deepEqual(tables.map(({ name }) => name), [
    "account_invites", "account_profiles", "account_sessions", "account_users", "content_issue_reports", "formal_content_issue_reports",
    "formal_study_allocations",
    "formal_study_daily_plans", "formal_study_elective_sessions", "formal_study_sessions",
    "kana_audio_deliveries", "learner_event_log_v2", "learning_answers", "learning_sessions",
    "regular_materials", "regular_practice_responses", "retired_learner_event_log", "retired_n3_study_exposures",
    "retired_n3_study_lessons", "retired_n3_study_sessions", "retired_n4_study_exposures", "retired_n4_study_lessons",
    "retired_n4_study_sessions", "retired_n5_study_sessions", "starter_review_sessions", "starter_study_answers",
    "starter_study_progress", "starter_word_checkpoints",
  ]);
  assert.equal(database.prepare("SELECT tbl_name FROM sqlite_schema WHERE name = 'learner_event_log_kana_session'").get()?.tbl_name,
    "retired_learner_event_log");
  assert.ok(database.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'learner_event_log_v2_kana_session'").get());
});

test("旧资料随数据库升级保留，学习活动可见性和高级选修默认为关闭", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "curve-events-test-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, "curve.sqlite");
  const legacy = new DatabaseSync(path);
  legacy.exec(`
    CREATE TABLE account_profiles (
      user_id TEXT PRIMARY KEY NOT NULL, goals TEXT NOT NULL, minutes INTEGER NOT NULL,
      domains TEXT NOT NULL
    ) STRICT;
    INSERT INTO account_profiles VALUES ('old-user', '["jlpt"]', 12, '["日常"]');
  `);
  legacy.close();
  const upgraded = openDatabase(path);
  try {
    assert.equal(upgraded.prepare("PRAGMA user_version").get()?.user_version, 20);
    assert.deepEqual({ ...upgraded.prepare(`
      SELECT goals, minutes, domains, show_learning_activity, starting_level, include_advanced_electives
      FROM account_profiles WHERE user_id = 'old-user'
    `).get() }, { goals: '["jlpt"]', minutes: 12, domains: '["日常"]', show_learning_activity: 0, starting_level: null,
      include_advanced_electives: 0 });
  } finally {
    upgraded.close();
  }
});

test("历史作答和旧镜像回退期间的新增记录在 v16 退役时补齐，后续重开不再扫描旧练习表", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "curve-events-backfill-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, "curve.sqlite");
  const legacy = new DatabaseSync(path);
  const timestamp = "2026-12-01T16:00:00Z";
  const evidence = {
    user: "learner", item: "k.あ", ts: timestamp, dim: "认读", outcome: "pass", evidence: "strong", modality: "typed",
  };
  legacy.exec(`
    CREATE TABLE learning_sessions (id TEXT PRIMARY KEY, user_id TEXT, day TEXT, mode TEXT, exit_passed INTEGER);
    CREATE TABLE learning_answers (seq INTEGER PRIMARY KEY, user_id TEXT, session_id TEXT, question_id TEXT, evidence_json TEXT,
      feedback_json TEXT, response_ms INTEGER, review_due INTEGER DEFAULT 0);
    CREATE TABLE starter_study_progress (user_id TEXT, lesson_id TEXT, stage TEXT, version INTEGER);
    CREATE TABLE starter_study_answers (user_id TEXT, lesson_id TEXT, version INTEGER, kind TEXT, submitted_at TEXT, correct INTEGER);
    INSERT INTO learning_sessions VALUES
      ('session', 'learner', '2026-12-01', 'daily', 0), ('exit', 'learner', '2026-12-01', 'exit', 1);
    INSERT INTO learning_answers (user_id, session_id, question_id, feedback_json, response_ms)
      VALUES ('learner', 'session', 'ungraded', NULL, 500), ('learner', 'exit', 'exit-answer', '{"correct":true}', 650);
    INSERT INTO starter_study_progress VALUES ('learner', 'starter.01', 'complete', 8);
    INSERT INTO starter_study_answers VALUES ('learner', 'starter.01', 2, 'dictation', '${timestamp}', 1);
  `);
  legacy.prepare(`
    INSERT INTO learning_answers (user_id, session_id, question_id, evidence_json, feedback_json, response_ms, review_due)
    VALUES ('learner', 'session', 'first', ?, NULL, 321, 0), ('learner', 'session', 'second', ?, '{"correct":false}', 654, 1)
  `).run(JSON.stringify(evidence), JSON.stringify(evidence));
  legacy.close();

  let upgraded = openDatabaseWithStudyBridge(path);
  try {
    const events = readLearnerEvents(upgraded, "learner");
    assert.equal(events.length, 6);
    assert.deepEqual(events.filter((event) => event.kind === "attempt").map((event) => event.attemptId),
      ["exit-answer", "first", "second", "starter.01:2"]);
    const first = events.find((event) => event.kind === "attempt" && event.attemptId === "first");
    assert.equal(first?.kind, "attempt");
    assert.equal(first.correct, null);
    assert.deepEqual(first.evidence, evidence);
    assert.equal(first.sessionId, "session");
    assert.equal(first.questionKind, "read");
    const second = events.find((event) => event.kind === "attempt" && event.attemptId === "second");
    assert.equal(second?.kind, "attempt");
    assert.equal(second.correct, false);
    assert.equal(second.responseMs, 654);
    assert.equal(second.reviewDue, true);
    const starter = events.find((event) => event.kind === "attempt" && event.source === "starter");
    assert.equal(starter?.kind, "attempt");
    assert.equal(starter.responseMs, null);
    assert.equal(starter.lessonId, "starter.01");
    assert.equal(starter.stage, "dictation");
    assert.equal(starter.sentence, null);
    assert.equal(starter.strength, "weak");
    const exit = events.find((event) => event.kind === "exit_passed");
    assert.equal(exit?.kind, "exit_passed");
    assert.equal(exit.targetId, "exit");
    assert.equal(exit.day, "2026-12-01");
    assert.equal(exit.occurredAt, null);
    const exitAttempt = events.find((event) => event.kind === "attempt" && event.attemptId === "exit-answer");
    assert.equal(exitAttempt?.kind, "attempt");
    assert.equal(exitAttempt.sessionId, exit.targetId);
    assert.equal(exitAttempt.questionKind, "exit");
    const completion = events.find((event) => event.kind === "starter_completed");
    assert.equal(completion?.kind, "starter_completed");
    assert.equal(completion.targetId, "starter.01");
    assert.equal(completion.occurredAt, null);
  } finally {
    upgraded.close();
  }

  const rolledBack = new DatabaseSync(path);
  rolledBack.exec(`
    INSERT INTO learning_answers (user_id, session_id, question_id, feedback_json, response_ms)
      VALUES ('learner', 'session', 'rollback-answer', '{"correct":true}', 432);
    INSERT INTO starter_study_answers (user_id, lesson_id, version, kind, submitted_at, correct)
      VALUES ('learner', 'starter.01', 9, 'substitution', '${timestamp}', 0);
  `);
  rolledBack.close();

  for (let reopen = 0; reopen < 2; reopen++) {
    upgraded = openDatabase(path);
    try {
      assert.equal(upgraded.prepare("PRAGMA user_version").get()?.user_version, 20);
      assert.deepEqual(readLearnerEvents(upgraded, "learner").filter((event) => event.kind === "attempt")
        .map((event) => event.attemptId), ["exit-answer", "first", "second", "starter.01:2", "rollback-answer", "starter.01:9"]);
      if (reopen === 0) {
        upgraded.exec(`INSERT INTO learning_answers (user_id, session_id, question_id, feedback_json, response_ms)
          VALUES ('learner', 'session', 'scratch-only-after-retirement', '{"correct":true}', 320)`);
      }
    } finally {
      upgraded.close();
    }
  }
});

test("统一事件按来源、用户及作答标识去重，重复写入保留原始上下文", () => {
  const database = openDatabase(":memory:");
  try {
    const occurredAt = "2026-12-01T16:00:00Z";
    const sentence = {
      strength: "weak" as const, lessonId: "starter.01", stage: "dictation" as const,
      materialId: "s.starter.01.a", materialVersion: "recorded-version", itemIds: ["w.水.1", "g.は.主題"],
    };
    const attempt = {
      userId: "first", source: "starter" as const, attemptId: starterAttemptId("starter.01", 2),
      occurredAt, correct: false, responseMs: 482, sentence,
    };
    appendLearnerAttempt(database, attempt);
    appendLearnerAttempt(database, { ...attempt, correct: true, responseMs: 123, sentence: undefined });
    appendLearnerAttempt(database, { ...attempt, source: "kana", sentence: undefined });
    appendLearnerAttempt(database, { ...attempt, userId: "second" });
    appendLearnerMilestone(database, { userId: "first", kind: "starter_completed", targetId: "starter.01", occurredAt });
    appendLearnerMilestone(database, { userId: "first", kind: "starter_completed", targetId: "starter.01", occurredAt });
    const events = readLearnerEvents(database, "first");
    assert.equal(events.length, 3);
    const [first, kana, completed] = events;
    assert.equal(first.kind, "attempt");
    assert.equal(first.correct, false);
    assert.equal(first.responseMs, 482);
    assert.deepEqual(first.sentence, sentence);
    assert.equal(first.strength, "weak");
    assert.equal(kana.kind, "attempt");
    assert.equal(kana.source, "kana");
    assert.equal(kana.strength, null);
    assert.equal(completed.kind, "starter_completed");
    assert.equal(completed.occurredAt, occurredAt);
    assert.equal(readLearnerEvents(database, "second").length, 1);
  } finally {
    database.close();
  }
});

test("学习事件按真实活动分类，出口通过离开课次表仍能区分文字种类", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  const occurredAt = "2026-12-02T06:00:00.000Z";
  database.exec(`
    INSERT INTO learning_sessions (id, user_id, day, mode, steps_json, step_count, kana_script)
    VALUES ('old-hiragana', 'one', '2026-12-02', 'exit', '[]', 0, 'hiragana'),
           ('old-katakana', 'one', '2026-12-02', 'exit', '[]', 0, 'katakana');
  `);
  appendLearnerMilestone(database, { userId: "one", kind: "exit_passed", targetId: "old-hiragana", occurredAt });
  appendLearnerMilestone(database, { userId: "one", kind: "exit_passed", targetId: "old-katakana", occurredAt });
  const read = { user: "one", kind: "concept_read", concept: "c.topic", ts: occurredAt } as const;
  const revisited = { ...read, kind: "concept_reshown" } as const;
  const declared = { user: "one", kind: "declare_mastered", item: "w.水.1", ts: occurredAt } as const;
  appendStarterConceptEvent(database, "one", "concept-checkpoint", occurredAt, read);
  appendStarterConceptEvent(database, "one", "concept-reminder", occurredAt, revisited);
  appendStarterEvidenceEvent(database, "declaration", declared);
  database.exec("DELETE FROM learning_sessions;");
  assert.deepEqual([...readKanaExitTargets(database, "one", "hiragana")], ["old-hiragana"]);
  assert.deepEqual([...readKanaExitTargets(database, "one", "katakana")], ["old-katakana"]);
  assert.deepEqual(readLearnerEvents(database, "one").map(({ kind }) => kind),
    ["exit_passed", "exit_passed", "concept_read", "concept_reshown", "declare_mastered"]);
  assert.deepEqual(readLearnerEvidence(database, "one"), [read, revisited, declared]);
});

test("已有旧版日志保持原序号，回退时旧版直接写入也进入新日志", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "curve-event-upgrade-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, "curve.sqlite");
  const prior = new DatabaseSync(path);
  for (const migrate of [migrateAccounts, migrateStudy, migrateStudyVersions, migrateStarterWordCheckpoints,
    migrateStarterReviewSessions, migrateKanaScript, migrateRegularMaterials]) migrate(prior);
  prior.exec(`
    PRAGMA user_version = 7;
    INSERT INTO learning_sessions (id, user_id, day, mode, steps_json, step_count, kana_script)
    VALUES ('historical-exit', 'learner', '2026-12-01', 'exit', '[]', 20, 'katakana');
    INSERT INTO learner_event_log (seq, user_id, kind, source, target_id) VALUES
      (5, 'learner', 'exit_passed', 'kana', 'historical-exit'),
      (7, 'learner', 'starter_completed', 'starter', 'starter.01');
  `);
  prior.close();

  const upgraded = openDatabaseWithStudyBridge(path);
  appendRegularLearnerEvent(upgraded, { userId: "learner", materialId: "reading", kind: "reading_completed",
    targetId: "reading", occurredAt: "2026-12-02T08:00:00Z" });
  upgraded.close();

  const rolledBack = new DatabaseSync(path);
  assert.equal(rolledBack.prepare("SELECT count(*) AS total FROM learner_event_log").get()?.total, 2);
  rolledBack.exec(`
    INSERT INTO learner_event_log (user_id, kind, source, target_id, correct)
    VALUES ('learner', 'attempt', 'kana', 'rollback-attempt', 1);
    DELETE FROM learning_sessions;
  `);
  rolledBack.close();

  const reopened = openDatabase(path);
  context.after(() => reopened.close());
  assert.deepEqual(readLearnerEvents(reopened, "learner").map(({ seq, kind }) => [seq, kind]),
    [[5, "exit_passed"], [7, "starter_completed"], [8, "reading_completed"], [9, "attempt"]]);
  assert.deepEqual([...readKanaExitTargets(reopened, "learner", "katakana")], ["historical-exit"]);
});

test("未来版本独有的事件和证据不阻断已知学习记录的重放", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  const occurredAt = "2026-12-02T08:00:00.000Z";
  appendLearnerMilestone(database, { userId: "learner", kind: "starter_completed", targetId: "starter.01", occurredAt });
  database.exec(`
    INSERT INTO learner_event_log_v2 (user_id, source, kind, target_id, payload_json)
    VALUES ('learner', 'future-source', 'future_event', 'future.1', '{"evidence":{"future":true}}');
  `);
  assert.deepEqual(readLearnerEvents(database, "learner").map(({ kind }) => kind), ["starter_completed"]);
  assert.deepEqual(readLearnerEvidence(database, "learner"), []);
});
