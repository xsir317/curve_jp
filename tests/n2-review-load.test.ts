import assert from "node:assert/strict";
import { test } from "node:test";
import { simulateReviewLoad, summarizeReviewLoad } from "../tools/simulate-n2-review-load.ts";

test("introduces at most the daily limit and stops introducing words when the pool runs out", () => {
  const days = simulateReviewLoad({ words: 23, newPerDay: 10, days: 30, errorRate: 0, seed: 42 });
  assert.deepEqual(days.slice(0, 4).map(({ introduced }) => introduced), [10, 10, 3, 0]);
  assert.equal(days.reduce((total, { introduced }) => total + introduced, 0), 23);
  assert.equal(days[0]!.reviews, 0);
  assert.ok(days.slice(3).some(({ reviews }) => reviews > 0));
  assert.ok(days.every(({ errors }) => errors === 0));
});

test("counts failed reviews once per word per day and reproduces results for the same seed", () => {
  const options = { words: 1, newPerDay: 1, days: 30, seed: 43 };
  const failed = simulateReviewLoad({ ...options, errorRate: 1 });
  assert.ok(failed.some(({ errors }) => errors === 1));
  assert.ok(failed.every(({ reviews, errors }) => reviews <= 1 && reviews === errors));
  const mixed = { ...options, words: 100, errorRate: 0.13 };
  assert.deepEqual(simulateReviewLoad(mixed), simulateReviewLoad(mixed));
});

test("summarizes daily load over an inclusive window across runs", () => {
  const day = (reviews: number) => ({ introduced: 10, reviews, errors: 0 });
  const runs = [[day(1), day(2), day(4)], [day(8), day(6), day(8)]];
  assert.deepEqual(summarizeReviewLoad(runs, 2, 3), { mean: 5, p95: 8, max: 8 });
});
