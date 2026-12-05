import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import type { FormalStudyQuestion } from "../src/domain/formal-study.ts";
import { backupDatabase, restoreDatabase } from "../src/server/backup.ts";
import { openDatabase } from "../src/server/database.ts";
import { migrateAccounts } from "../src/server/db-migrations/001-accounts.ts";
import { migrateStudy } from "../src/server/db-migrations/002-study.ts";
import { migrateStudyVersions } from "../src/server/db-migrations/003-study-versions.ts";
import { migrateStarterWordCheckpoints } from "../src/server/db-migrations/004-starter-word-checkpoints.ts";
import { migrateStarterReviewSessions } from "../src/server/db-migrations/005-starter-review-sessions.ts";
import { migrateKanaScript } from "../src/server/db-migrations/006-kana-script.ts";
import { migrateRegularMaterials } from "../src/server/db-migrations/007-regular-materials.ts";
import { migrateLearnerEventLog } from "../src/server/db-migrations/008-learner-event-log.ts";
import { migrateRegularPractice } from "../src/server/db-migrations/009-regular-practice.ts";
import { migrateN5StudySessions } from "../src/server/db-migrations/010-n5-study-sessions.ts";
import { migrateN4Study } from "../src/server/db-migrations/011-n4-study.ts";
import { migrateLearningStart } from "../src/server/db-migrations/012-learning-start.ts";
import { migrateFormalStudyQuota } from "../src/server/db-migrations/013-formal-study-quota.ts";
import { migrateN3Study } from "../src/server/db-migrations/014-n3-study.ts";
import { migrateFormalStudy } from "../src/server/db-migrations/015-formal-study.ts";
import { formalStudyRemaining, reserveFormalStudy } from "../src/server/formal-study-quota.ts";
import { FormalStudySchedule } from "../src/server/formal-study-schedule.ts";
import {
  readFormalStudyCompletions, readFormalStudyEncounters, readFormalStudySession, recordFormalStudyCompletion,
  recordFormalStudyEncounter, saveFormalStudySession,
} from "../src/server/formal-study-store.ts";
import { exportLearnerEvents } from "../src/server/learner-event-export.ts";
import { appendStudyAttempt, readLearnerEvidence, readLearnerEvents } from "../src/server/learner-events.ts";

const user = "learner";
const timestamp = "2026-12-04T17:02:03.000Z";
const day = "2026-12-05";

function legacyDatabaseV14(filename: string) {
  const database = new DatabaseSync(filename);
  for (const migrate of [migrateAccounts, migrateStudy, migrateStudyVersions, migrateStarterWordCheckpoints,
    migrateStarterReviewSessions, migrateKanaScript, migrateRegularMaterials, migrateLearnerEventLog, migrateRegularPractice,
    migrateN5StudySessions, migrateN4Study, migrateLearningStart, migrateFormalStudyQuota, migrateN3Study]) migrate(database);
  database.exec("PRAGMA user_version = 14");
  return database;
}

test("v14 正式课程断点、已有额度及学习事件由备份恢复并升级后续接，旧镜像写入同步到共用记录", async (context) => {
  const directory = mkdtempSync(join(tmpdir(), "curve-formal-migration-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const originalPath = join(directory, "curve-v14.sqlite");
  const snapshot = join(directory, "curve-v14-backup.sqlite");
  const path = join(directory, "curve-restored.sqlite");
  const old = legacyDatabaseV14(originalPath);
  const n5 = { id: "legacy-n5", day, plan: '{"steps":[{"step":{"kind":"learn"}}]}', cursor: 1, feedback: '{"correct":false}' };
  const n4 = { id: "legacy-n4", day: null, plan: '{"mode":"lesson","steps":[{"id":"old-step"}]}', cursor: 0, feedback: null };
  old.prepare("INSERT INTO n5_study_sessions VALUES (?, ?, ?, ?, ?, ?)").run(user, n5.id, day, n5.plan, n5.cursor, n5.feedback);
  old.prepare("INSERT INTO n4_study_sessions VALUES (?, ?, ?, ?, ?)").run(user, n4.id, n4.plan, n4.cursor, n4.feedback);
  old.prepare("INSERT INTO n3_study_sessions VALUES (?, ?, ?, ?, ?)").run(user, n4.id, n4.plan, n4.cursor, n4.feedback);
  old.prepare("INSERT INTO n4_study_exposures VALUES (?, ?, ?)").run(user, "card-a", timestamp);
  old.prepare("INSERT INTO n3_study_lessons VALUES (?, ?, ?)").run(user, "lesson-a", timestamp);
  const evidence = { user, ts: timestamp, item: "w.明日.1", dim: "读音", outcome: "fail", evidence: "strong", modality: "typed" } as const;
  appendStudyAttempt(old, "n4-study", { userId: user, attemptId: "old-answer", day, sessionId: n4.id, evidence,
    reviewDue: false, submission: { kind: "typed", value: "あた" }, contentVersion: "r1" });
  old.prepare("INSERT INTO formal_study_allocations (session_id, user_id, day, level, new_targets) VALUES (?, ?, ?, ?, ?)")
    .run(n4.id, user, day, "N4", 2);
  old.close();
  await backupDatabase(originalPath, snapshot, [directory]);
  await restoreDatabase(snapshot, path, [directory]);

  const upgraded = new DatabaseSync(path);
  migrateFormalStudy(upgraded);
  upgraded.exec("PRAGMA user_version = 15");
  try {
    assert.deepEqual({ ...readFormalStudySession(upgraded, user, "N5") }, n5);
    assert.deepEqual({ ...readFormalStudySession(upgraded, user, "N4") }, n4);
    assert.deepEqual({ ...readFormalStudySession(upgraded, user, "N3") }, n4);
    assert.equal(formalStudyRemaining(upgraded, user, new Date(timestamp)), 37);
    assert.deepEqual(readFormalStudyEncounters(upgraded, user, "N5"), new Set());
    assert.deepEqual(readFormalStudyEncounters(upgraded, user, "N4"), new Set(["card-a"]));
    assert.deepEqual(readFormalStudyCompletions(upgraded, user, "N3"), new Set(["lesson-a"]));
    assert.deepEqual(readLearnerEvidence(upgraded, user), [evidence]);
    assert.equal(readLearnerEvents(upgraded, user)[0]?.seq, 1);
    const backfilled = readLearnerEvents(upgraded, user).find(({ kind }) => kind === "study_card_encountered");
    assert.deepEqual(backfilled && [backfilled.occurredAt, backfilled.day], [timestamp, day]);

    upgraded.prepare("UPDATE formal_study_sessions SET day = ? WHERE user_id = ? AND scope = 'N4'").run(day, user);
  } finally {
    upgraded.close();
  }

  const previousImage = new DatabaseSync(path);
  previousImage.prepare("UPDATE n4_study_sessions SET cursor = 2 WHERE user_id = ?").run(user);
  previousImage.prepare("INSERT INTO n3_study_exposures VALUES (?, ?, ?)").run(user, "card-rollback", timestamp);
  previousImage.prepare("INSERT INTO formal_study_allocations (session_id, user_id, day, level, new_targets) VALUES (?, ?, ?, ?, ?)")
    .run(n5.id, user, day, "N5", 1);
  const nextDay = "2026-12-06";
  previousImage.prepare("UPDATE n5_study_sessions SET day = ?, cursor = 2, feedback = NULL WHERE user_id = ?").run(nextDay, user);
  previousImage.close();

  const reopened = new DatabaseSync(path);
  try {
    assert.equal(readFormalStudySession(reopened, user, "N4")?.cursor, 2);
    assert.equal(readFormalStudySession(reopened, user, "N4")?.day, day);
    assert.deepEqual({ ...readFormalStudySession(reopened, user, "N5") }, { ...n5, day: nextDay, cursor: 2, feedback: null });
    assert.equal(formalStudyRemaining(reopened, user, new Date(`${nextDay}T03:00:00+08:00`)), 40);
    assert.deepEqual(readFormalStudyEncounters(reopened, user, "N3"), new Set(["card-rollback"]));
    assert.equal(readLearnerEvents(reopened, user).filter(({ kind }) => kind === "study_card_encountered").length, 2);
    assert.equal(reopened.prepare("PRAGMA integrity_check").get()?.integrity_check, "ok");
    assert.deepEqual(reopened.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    reopened.close();
  }
});

test("正式课即使在旧表仍存在时也只写公共课次和里程碑", (context) => {
  const database = legacyDatabaseV14(":memory:");
  context.after(() => database.close());
  migrateFormalStudy(database);
  database.exec("PRAGMA user_version = 15");
  for (const [scope, table] of [["N5", "n5_study_sessions"], ["N4", "n4_study_sessions"], ["N3", "n3_study_sessions"]] as const) {
    const plan = '{"steps":[]}';
    const snapshot = { id: `snapshot-${scope}`, day, plan, cursor: 0, feedback: null };
    saveFormalStudySession(database, user, scope, snapshot);
    assert.deepEqual({ ...readFormalStudySession(database, user, scope) }, snapshot);

    const next = { ...snapshot, day: scope === "N5" ? day : null, cursor: 1, feedback: '{"correct":true}' };
    saveFormalStudySession(database, user, scope, next);
    assert.deepEqual({ ...readFormalStudySession(database, user, scope) }, { ...next, day });
    assert.equal(database.prepare(`SELECT id FROM ${table} WHERE user_id = ?`).get(user), undefined);
  }
  assert.ok(recordFormalStudyEncounter(database, { userId: user, level: "N4", targetId: "card", occurredAt: timestamp }));
  assert.ok(recordFormalStudyCompletion(database, { userId: user, level: "N3", targetId: "lesson", occurredAt: timestamp }));
  assert.deepEqual(readFormalStudyEncounters(database, user, "N4"), new Set(["card"]));
  assert.deepEqual(readFormalStudyCompletions(database, user, "N3"), new Set(["lesson"]));
  assert.equal(database.prepare("SELECT card_id FROM n4_study_exposures").get(), undefined);
  assert.equal(database.prepare("SELECT lesson_id FROM n3_study_lessons").get(), undefined);
});

test("016 迁移归档旧表后，正式课断点、额度及进度直接写公共表", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  assert.equal(database.prepare("PRAGMA user_version").get()?.user_version, 16);
  for (const scope of ["N5", "N4", "N3"] as const) {
    const plan = '{"steps":[{"step":{"kind":"learn"}}]}';
    const snapshot = { id: `snapshot-${scope}`, day, plan, cursor: 0, feedback: null };
    saveFormalStudySession(database, user, scope, snapshot);
    assert.deepEqual({ ...readFormalStudySession(database, user, scope) }, snapshot);
  }
  assert.equal(formalStudyRemaining(database, user, new Date(timestamp)), 39);
  reserveFormalStudy(database, { user, now: new Date(timestamp), level: "N4", sessionId: "snapshot-N4", count: 3 });
  assert.equal(formalStudyRemaining(database, user, new Date(timestamp)), 36);

  assert.ok(recordFormalStudyEncounter(database, { userId: user, level: "N4", targetId: "card", occurredAt: timestamp }));
  assert.ok(recordFormalStudyCompletion(database, { userId: user, level: "N3", targetId: "lesson", occurredAt: timestamp }));
  assert.deepEqual(readFormalStudyEncounters(database, user, "N4"), new Set(["card"]));
  assert.deepEqual(readFormalStudyCompletions(database, user, "N3"), new Set(["lesson"]));
  for (const table of ["n5_study_sessions", "n4_study_sessions", "n3_study_sessions", "n4_study_exposures",
    "n3_study_exposures", "n4_study_lessons", "n3_study_lessons"]) {
    assert.equal(database.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name = ?").get(table), undefined);
    assert.equal(database.prepare(`SELECT count(*) AS total FROM retired_${table}`).get()?.total, 0);
  }
});

test("新级别与共用复习直接使用同一套存储，里程碑幂等且能导出", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "curve-formal-store-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, "curve.sqlite");
  const database = openDatabase(path);
  try {
    for (const scope of ["N5", "N4", "N3", "N2", "N1", "review"] as const) {
      const snapshot = { id: `snapshot-${scope}`, day, plan: '{"steps":[]}', cursor: 0, feedback: null };
      saveFormalStudySession(database, user, scope, snapshot);
      assert.deepEqual({ ...readFormalStudySession(database, user, scope) }, snapshot);
    }
    reserveFormalStudy(database, { user, now: new Date(timestamp), level: "N2", sessionId: "snapshot-N2", count: 15 });
    reserveFormalStudy(database, { user, now: new Date(timestamp), level: "N1", sessionId: "snapshot-N1", count: 20 });
    assert.equal(formalStudyRemaining(database, user, new Date(timestamp)), 5);

    const card = { userId: user, level: "N4", targetId: "card-7", occurredAt: timestamp, day, lessonId: "lesson-1",
      contentVersion: "verified-content", sessionId: "snapshot-N4" } as const;
    assert.ok(recordFormalStudyEncounter(database, card));
    assert.equal(recordFormalStudyEncounter(database, { ...card, contentVersion: "later-version" }), false);
    assert.ok(recordFormalStudyCompletion(database, { ...card, level: "N2", targetId: "lesson-1", sessionId: "snapshot-N2" }));
    assert.deepEqual(readFormalStudyEncounters(database, user, "N4"), new Set(["card-7"]));
    assert.deepEqual(readFormalStudyCompletions(database, user, "N2"), new Set(["lesson-1"]));
    assert.deepEqual(readFormalStudyEncounters(database, "another-learner", "N4"), new Set());
    assert.deepEqual(readLearnerEvidence(database, user), []);
  } finally {
    database.close();
  }
  const rows = [...exportLearnerEvents(path)].slice(1).map((line) => JSON.parse(line));
  assert.deepEqual(rows.map(({ kind, source, level, targetId, contentVersion }) => [kind, source, level, targetId, contentVersion]), [
    ["study_card_encountered", "n4-study", "N4", "card-7", "verified-content"],
    ["study_lesson_completed", "n2-study", "N2", "lesson-1", "verified-content"],
  ]);
  assert.equal(rows.some((row) => Object.hasOwn(row, "sessionId")), false);
});

test("旧级别和共用复习的跨日断点仍可续学，其他入口不重复安排未做完的题", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  database.exec(`
    INSERT INTO account_users VALUES ('learner', 'learner', 'learner', 'salt', 'hash');
    INSERT INTO account_profiles (user_id, goals, minutes, domains) VALUES ('learner', '[]', 2, '[]');
  `);
  const makeQuestion = (item: string): FormalStudyQuestion => ({ id: `q.${item}`, cardId: item, item, dimension: "读音",
    level: "N5", kind: "reading", contentVersion: "r1", prompt: "写成假名。", accepted: ["かくにん"],
    feedback: "確認", answerMode: "kana", estimatedSeconds: 30 });
  const old = makeQuestion("pending-old-n4");
  const shared = makeQuestion("pending-shared");
  const n5 = makeQuestion("pending-n5");
  const remaining = makeQuestion("independent");
  const overflow = makeQuestion("over-budget");
  const oldPlan = { mode: "review", version: "legacy-r1", title: "N4 到期复习", steps: [
    { id: "old-step", kind: "question", question: { ...old, level: undefined, estimatedSeconds: undefined } },
  ] };
  const sharedPlan = { mode: "review", version: "shared", title: "今日复习", steps: [
    { id: "already-completed", kind: "question", question: { ...makeQuestion("completed"), estimatedSeconds: 90 } },
    { id: "shared-step", kind: "question", question: { ...shared, estimatedSeconds: 40 } },
  ] };
  const n5Step = (assessment: FormalStudyQuestion) => ({
    step: { kind: "review", id: `step.${assessment.item}` }, grading: { item: assessment.item, dimension: assessment.dimension },
  });
  const n5Snapshot = { id: "n5-review", day, plan: JSON.stringify({ steps: [n5Step(n5)] }), cursor: 0, feedback: null };
  saveFormalStudySession(database, user, "N4", { id: "legacy-review", day: null, plan: JSON.stringify(oldPlan), cursor: 0, feedback: null });
  saveFormalStudySession(database, user, "review", { id: "shared-review", day, plan: JSON.stringify(sharedPlan), cursor: 1, feedback: null });
  saveFormalStudySession(database, user, "N5", n5Snapshot);

  const scheduler = new FormalStudySchedule(database, () => [old, shared, n5, remaining, overflow]
    .map((question) => ({ question, introduced: true })));
  const today = new Date("2026-12-06T04:00:00.000Z");
  assert.deepEqual(scheduler.preview(user, today), { due: 2, available: 1, newSeconds: 8 });
  const reserved = scheduler.takeReview(user, today, "N5");
  assert.deepEqual(reserved.map(({ item }) => item), [remaining.item]);
  assert.equal(readFormalStudySession(database, user, "N4")?.id, "legacy-review");
  assert.equal(readFormalStudySession(database, user, "review")?.cursor, 1);
  saveFormalStudySession(database, user, "N5", { ...n5Snapshot, plan: JSON.stringify({ steps: [n5Step(n5), n5Step(remaining)] }) });
  assert.deepEqual(scheduler.preview(user, today), { due: 1, available: 0, newSeconds: 8, extraAvailable: true });
});
