import assert from "node:assert/strict";
import { test } from "node:test";
import type { FormalStudyLevel, FormalStudyQuestion } from "../src/domain/formal-study.ts";
import { Accounts } from "../src/server/accounts.ts";
import { openDatabase } from "../src/server/database.ts";
import { FormalStudySchedule } from "../src/server/formal-study-schedule.ts";

function question(level: FormalStudyLevel, item: string, seconds: number,
  dimension: FormalStudyQuestion["dimension"] = "读音"): FormalStudyQuestion {
  return { id: `${level}-${item}`, cardId: item, item, dimension, level, kind: "reading", contentVersion: `${level}-r1`,
    prompt: "確認の読み方は？", accepted: ["かくにん"], feedback: "確認", answerMode: "kana", estimatedSeconds: seconds };
}

test("各级复习和新学从同一每日计划取题，共享要求去重且超额题仍到期", () => {
  using database = openDatabase(":memory:");
  const accounts = new Accounts(database);
  const user = accounts.register({ inviteCode: accounts.createInvite(), username: "shared-test", password: "test-password" }).userId;
  database.prepare("INSERT INTO account_profiles (user_id,goals,minutes,domains) VALUES (?,?,?,?)").run(user, "[]", 10, "[]");
  const n5 = question("N5", "shared", 120);
  const n4 = question("N4", "shared", 150);
  const n4Advanced = question("N4", "req.shared.formal-reading", 150);
  const n3 = Array.from({ length: 3 }, (_, i) => question("N3", `other-${i}`, 150));
  const scheduler = () => new FormalStudySchedule(database, () => [n5, n4, n4Advanced, ...n3]
    .map((question) => ({ question, introduced: true })));
  const now = new Date("2026-12-05T07:00:00Z");
  assert.deepEqual(scheduler().preview(user, now), { due: 5, available: 4, newSeconds: 30 });
  assert.deepEqual(scheduler().takeReview(user, now, "N5").map(({ item }) => item), ["shared"]);
  assert.deepEqual(scheduler().takeReview(user, now, "N4").map(({ item }) => item), ["req.shared.formal-reading"]);
  assert.deepEqual(scheduler().takeReview(user, now).map(({ item }) => item), ["other-0", "other-1"]);
  assert.deepEqual(scheduler().takeReview(user, now), []);
  assert.deepEqual(scheduler().preview(user, now), { due: 1, available: 0, newSeconds: 30, extraAvailable: true });
  scheduler().reserveNew(user, now, 30);
  assert.equal(scheduler().preview(user, now).newSeconds, 0);
  assert.equal(scheduler().preview(user, new Date("2026-12-06T07:00:00Z")).available, 4);
});

test("显式加练使用同一候选和去重记录，每天最多安排一组五分钟", () => {
  using database = openDatabase(":memory:");
  const accounts = new Accounts(database);
  const user = accounts.register({ inviteCode: accounts.createInvite(), username: "extra-test", password: "test-password" }).userId;
  database.prepare("INSERT INTO account_profiles (user_id,goals,minutes,domains) VALUES (?,?,?,?)").run(user, "[]", 10, "[]");
  const schedule = new FormalStudySchedule(database, () => Array.from({ length: 12 }, (_, index) =>
    ({ question: question("N3", `w.${index}`, 120), introduced: true })));
  const now = new Date("2026-12-05T07:00:00Z");
  assert.deepEqual(schedule.takeExtraReview(user, now), []);
  assert.equal(schedule.takeReview(user, now).length, 5);
  assert.equal(schedule.preview(user, now).extraAvailable, true);
  assert.equal(schedule.takeExtraReview(user, now).length, 2);
  assert.deepEqual(schedule.takeExtraReview(user, now), []);
  assert.deepEqual(schedule.preview(user, now), { due: 5, available: 0, newSeconds: 0 });
});
