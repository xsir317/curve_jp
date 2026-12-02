import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Accounts } from "../src/server/accounts.ts";
import { openDatabase } from "../src/server/database.ts";
import { exportLearnerEvents } from "../src/server/learner-event-export.ts";
import { appendLearnerAttempt, appendLearnerMilestone, appendRegularLearnerEvent, appendStarterEvidenceEvent } from "../src/server/learner-events.ts";

test("事件导出以可判别的版本头开头，按顺序保留学习证据且省略认证和课次会话", (context) => {
  const dir = mkdtempSync(join(tmpdir(), "curve-export-"));
  const path = join(dir, "source.sqlite");
  const database = openDatabase(path);
  context.after(() => {
    database.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const accounts = new Accounts(database);
  const inviteCode = accounts.createInvite();
  const { userId, token } = accounts.register({ username: "export-test-account", password: "private-auth-password", inviteCode });
  const occurredAt = "2026-12-02T06:00:00.000Z";
  const declarationId = "a80f9e3d-12b5-4572-9b98-678d5dcee5bb";
  const proof = { user: userId, item: "w.水.1", dim: "读音", outcome: "pass", evidence: "strong", modality: "typed",
    context: "starter-review:internal-session", ts: occurredAt, spot_check_for: declarationId } as const;
  appendLearnerMilestone(database, { userId, kind: "exit_passed", targetId: "internal-exit-session", occurredAt });
  appendLearnerAttempt(database, {
    userId, source: "kana", attemptId: "detailed-attempt", occurredAt, responseMs: 175, correct: true,
    reviewDue: true, evidence: proof, contentVersion: "content-sha", audioVersions: ["audio-sha"],
    kana: { sessionId: "internal-lesson-session", questionKind: "read" },
    submission: { kind: "typed", value: "correct text" },
  });
  appendLearnerMilestone(database, { userId: "another-learner", kind: "starter_completed", targetId: "starter.03", occurredAt });
  appendStarterEvidenceEvent(database, "declaration", {
    user: userId, item: "w.水.1", kind: "declare_mastered", declaration_id: declarationId, ts: occurredAt,
  });
  appendRegularLearnerEvent(database, {
    userId, kind: "reading_answered", materialId: "reading.01", targetId: "reading.01:0", occurredAt,
    questionIndex: 0, optionId: "choice-1", correct: true,
  });
  appendRegularLearnerEvent(database, { userId, kind: "production_hinted", materialId: "reading.01",
    targetId: "reading.01", occurredAt, itemId: "g.です.名詞", correct: false });

  const output = [...exportLearnerEvents(path)];
  const decoded = output.map((line) => JSON.parse(line));
  assert.deepEqual(decoded[0], { format: "curve.learner-events", version: 2 });
  assert.deepEqual(decoded.slice(1).map(({ seq, kind }) => ({ seq, kind })), [
    { seq: 1, kind: "exit_passed" }, { seq: 2, kind: "attempt" }, { seq: 3, kind: "starter_completed" },
    { seq: 4, kind: "declare_mastered" }, { seq: 5, kind: "reading_answered" }, { seq: 6, kind: "production_hinted" },
  ]);
  assert.equal(decoded[1].script, "hiragana");
  assert.equal(decoded[2].userId, userId);
  assert.equal(decoded[2].evidence.item, "w.水.1");
  assert.equal(decoded[2].responseMs, 175);
  assert.equal(decoded[2].reviewDue, true);
  assert.equal(decoded[2].submission, undefined);
  assert.deepEqual(decoded[2].audioVersions, ["audio-sha"]);
  assert.equal(decoded[3].targetId, "starter.03");
  assert.equal(decoded[2].evidence.spot_check_for, decoded[4].evidence.declaration_id);
  assert.equal(decoded[4].evidence.declaration_id, declarationId);
  assert.deepEqual(decoded[5], {
    seq: 5, userId, occurredAt, day: null, kind: "reading_answered", source: "regular", materialId: "reading.01",
    questionIndex: 0, optionId: "choice-1", correct: true, strength: "weak",
  });
  assert.deepEqual(decoded[6], {
    seq: 6, userId, occurredAt, day: null, kind: "production_hinted", source: "regular", materialId: "reading.01",
    itemId: "g.です.名詞", correct: false, strength: "weak",
  });
  for (const secret of [token, inviteCode, "private-auth-password", "export-test-account", "internal-"]) {
    assert.ok(output.every((row) => !row.includes(secret)));
  }
});

test("导出保留首次错答的原文和所选选项，重复提交不会覆盖", (context) => {
  const dir = mkdtempSync(join(tmpdir(), "curve-export-input-"));
  const path = join(dir, "source.sqlite");
  const database = openDatabase(path);
  context.after(() => {
    database.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const input = { userId: "learner", source: "starter" as const, occurredAt: "2026-12-02T06:00:00.000Z", responseMs: 300 };
  const first = { kind: "typed", value: "  ａ？ " } as const;
  const option = { kind: "choice", value: "choice-2" } as const;
  assert.ok(appendLearnerAttempt(database, { ...input, attemptId: "typed", correct: false, submission: first }));
  assert.equal(appendLearnerAttempt(database, {
    ...input, attemptId: "typed", correct: false, submission: { kind: "typed", value: "duplicate" },
  }), false);
  assert.ok(appendLearnerAttempt(database, { ...input, attemptId: "choice", correct: true, submission: option }));
  const rows = [...exportLearnerEvents(path)].slice(1).map((line) => JSON.parse(line));
  assert.deepEqual(rows.map(({ submission }) => submission), [first, option]);
});

test("导出拒绝无日志的旧库并且不会新建数据库", (context) => {
  const dir = mkdtempSync(join(tmpdir(), "curve-export-old-"));
  context.after(() => rmSync(dir, { recursive: true, force: true }));
  const blank = join(dir, "blank.sqlite");
  writeFileSync(blank, "");
  assert.throws(() => [...exportLearnerEvents(blank)], /no such table: learner_event_log/iu);
  assert.throws(() => [...exportLearnerEvents(join(dir, "missing.sqlite"))], /open database file/iu);
});
