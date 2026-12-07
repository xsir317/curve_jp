import assert from "node:assert/strict";
import { test } from "node:test";
import type { FormalStudyQuestion } from "../src/domain/formal-study.ts";
import { openDatabase } from "../src/server/database.ts";
import { FormalStudySchedule } from "../src/server/formal-study-schedule.ts";
import { appendFormalStudyDeclaration, appendStarterEvidenceEvent, appendStudyAttempt, readLearnerEvidence } from "../src/server/learner-events.ts";
import { replayMastery } from "../src/server/mastery.ts";

const user = "learner";

function question(item: string, dimension: FormalStudyQuestion["dimension"] = "读音"): FormalStudyQuestion {
  return { id: `${item}:${dimension}`, cardId: item, item, dimension, level: "N4", kind: "reading", contentVersion: "r1",
    prompt: "写成假名。", accepted: ["かくにん"], feedback: "確認", answerMode: "kana", estimatedSeconds: 30 };
}

test("低重要性复习让位给普通内容，低重要性产出不纳入调度", () => {
  using database = openDatabase(":memory:");
  database.exec(`
    INSERT INTO account_users VALUES ('learner', 'learner', 'learner', 'salt', 'hash');
    INSERT INTO account_profiles (user_id, goals, minutes, domains) VALUES ('learner', '[]', 1, '[]');
  `);
  const schedule = new FormalStudySchedule(database, () => [
    { question: question("low-reading"), importance: "low", introduced: true },
    { question: question("normal"), importance: "normal", introduced: true },
    { question: question("low-writing", "产出"), importance: "low", introduced: true },
    { question: question("high"), importance: "high", introduced: true },
  ]);
  const now = new Date("2026-12-06T04:00:00Z");
  assert.equal(schedule.preview(user, now).due, 3);
  assert.equal(schedule.preview(user, now).lowImportanceDue, 1);
  assert.deepEqual(schedule.takeReview(user, now).map(({ item }) => item), ["normal", "high"]);
  assert.equal(schedule.preview(user, now).due, 1);
});

test("正式复习使用各词的重要程度，即使调用方已按旧口径预计算到期时间", () => {
  using database = openDatabase(":memory:");
  const now = new Date("2026-12-06T04:00:00.000Z");
  const schedule = new FormalStudySchedule(database, () => [
    { question: question("key"), importance: "low", introduced: true },
    { question: { ...question("key"), level: "N3" }, importance: "high", introduced: true },
    { question: question("extra"), importance: "low", introduced: true },
  ]);
  const events = ["01", "02", "05", "12", "22"].flatMap((day) => ["key", "extra"].map((item) =>
    ({ user, item, ts: `2026-11-${day}T04:00:00.000Z`, dim: "读音", outcome: "pass", evidence: "strong", modality: "typed" } as const)));
  const normal = replayMastery(events, user, now);
  const earlier = replayMastery(events, user, now, new Map([["key", "high"]])).find(({ item }) => item === "key")!;
  assert.ok(earlier.due < normal[0].due);
  const at = new Date(earlier.due);
  assert.equal(schedule.preview(user, at, undefined, { events, mastery: normal }).due, 1);
  assert.deepEqual(schedule.takeReview(user, at, undefined, { events, mastery: normal }).map(({ item }) => item), ["key"]);
});

test("正式课声明跨级生效，到期只抽查同一词的一种有效能力，失败恢复正常调度", () => {
  using database = openDatabase(":memory:");
  const item = "w.確認.1";
  const starter = "w.starter.1";
  const started = "2026-01-31T04:00:00.000Z";
  assert.ok(appendFormalStudyDeclaration(database, { userId: user, item, level: "N4", occurredAt: started, contentVersion: "r1" }));
  assert.equal(appendFormalStudyDeclaration(database, { userId: user, item, level: "N3", occurredAt: started, contentVersion: "r2" }), false);
  const [declaration] = readLearnerEvidence(database, user);
  assert.ok(declaration && "kind" in declaration && declaration.kind === "declare_mastered" && declaration.owner === "formal");
  const declarationId = declaration.declaration_id!;
  const raw = database.prepare(`SELECT json_extract(payload_json, '$.evidence.owner') AS owner
    FROM learner_event_log_v2 WHERE source = 'n4-study'`).get();
  assert.equal(raw?.owner, null, "旧镜像可读原始声明证据");
  appendStarterEvidenceEvent(database, "mastery:starter", { user, kind: "declare_mastered", item: starter, ts: started });
  const schedule = new FormalStudySchedule(database, () => [question(item, "产出"), question(item),
    { ...question(item), level: "N3" as const }, question(starter)].map((candidate) => ({ question: candidate, introduced: true })));
  assert.equal(schedule.preview(user, new Date("2026-03-31T03:59:59Z")).due, 0);

  function check(timestamp: string, outcome: "pass" | "fail") {
    const now = new Date(timestamp);
    const [check, ...other] = schedule.takeReview(user, now);
    assert.equal(other.length, 0);
    assert.equal(check?.item, item);
    assert.equal(check?.dimension, "读音");
    assert.equal(check?.spotCheckFor, declarationId);
    assert.equal(schedule.preview(user, now).available, 0, "另一入口不能再安排同一声明的抽查");
    appendStudyAttempt(database, "n4-study", { userId: user, attemptId: timestamp, day: timestamp.slice(0, 10),
      sessionId: "spot", reviewDue: true, submission: { kind: "typed", value: "かくにん" },
      evidence: { user, item, dim: check.dimension, ts: timestamp, outcome, evidence: "strong", modality: "typed",
        spot_check_for: declarationId } });
  }
  check("2026-03-31T04:00:00.000Z", "pass");
  assert.equal(schedule.preview(user, new Date("2026-07-31T03:59:59Z")).due, 0);
  check("2026-07-31T04:00:00.000Z", "fail");
  const ordinary = schedule.takeReview(user, new Date("2026-08-01T04:00:00Z"));
  assert.ok(ordinary.every((question) => question.item === item && !question.spotCheckFor));
  assert.deepEqual(new Set(ordinary.map(({ dimension }) => dimension)), new Set(["读音", "产出"]));
});
