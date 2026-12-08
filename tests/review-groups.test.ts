import assert from "node:assert/strict";
import { test } from "node:test";
import type { LearnerEvent } from "../src/domain/learner.ts";
import { groupedReviewContext, selectReviewChecks } from "../src/server/review-groups.ts";

test("独立抽查优先补验旧的跟练维度，避开当天已经回顾过的项目", () => {
  const questions = [
    { item: "a", dimension: "听辨" },
    { item: "a", dimension: "认读" },
    { item: "b", dimension: "听辨" },
    { item: "c", dimension: "听辨" },
  ] as const;
  const evidence: LearnerEvent[] = [
    { user: "learner", item: "a", dim: "认读", ts: "2026-12-02T01:00:00Z", outcome: "pass", evidence: "weak",
      context: groupedReviewContext, modality: "typed" },
    { user: "learner", item: "a", dim: "听辨", ts: "2026-12-03T01:00:00Z", outcome: "fail", evidence: "weak",
      context: groupedReviewContext, modality: "typed" },
    { user: "learner", item: "b", dim: "听辨", ts: "2026-12-02T01:00:00Z", outcome: "pass", evidence: "weak",
      context: groupedReviewContext, modality: "typed" },
    { user: "learner", item: "b", dim: "认读", ts: "2026-12-03T16:00:00Z", outcome: "pass", evidence: "weak",
      context: groupedReviewContext, modality: "typed" },
    { user: "learner", item: "c", dim: "听辨", ts: "2026-12-02T01:00:00Z", outcome: "pass", evidence: "weak",
      context: groupedReviewContext, modality: "typed" },
    { user: "learner", item: "c", dim: "听辨", ts: "2026-12-03T01:00:00Z", outcome: "pass", evidence: "strong", modality: "typed" },
  ];
  assert.deepEqual(selectReviewChecks(questions, ({ item }) => item, ({ dimension }) => dimension, evidence, "2026-12-04"),
    [questions[1]]);
});
