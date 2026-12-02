import assert from "node:assert/strict";
import { test } from "node:test";
import { loadContent } from "../src/content/load.ts";
import { openDatabase } from "../src/server/database.ts";
import { appendLearnerMilestone } from "../src/server/learner-events.ts";
import { StarterReview } from "../src/server/starter-review.ts";

test("起步复习作答及重试在事务内各只读取一次证据历史", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  const now = new Date("2026-12-02T08:00:00Z");
  const learner = "review-cost";
  appendLearnerMilestone(database, { userId: learner, kind: "starter_completed", targetId: "starter.01", occurredAt: now.toISOString() });
  const review = new StarterReview(database, loadContent(), () => now);
  const question = review.start(learner, 1).session?.question;
  assert.ok(question);

  let historyReads = 0;
  const prepare = database.prepare.bind(database);
  context.mock.method(database, "prepare", (query: string) => {
    if (query.includes("AS evidence FROM learner_event_log_v2")) historyReads++;
    return prepare(query);
  });
  const first = review.answer(learner, 1, question.id, "", null);
  assert.equal(historyReads, 1);
  assert.equal(first.feedback?.correct, false);
  historyReads = 0;
  assert.deepEqual(review.answer(learner, 1, question.id, "", null), first);
  assert.equal(historyReads, 1);
});
