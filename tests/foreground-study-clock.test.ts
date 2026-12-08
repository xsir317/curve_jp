import assert from "node:assert/strict";
import { test } from "node:test";
import { foregroundStudyClock } from "../src/web/foreground-study-clock.ts";

test("counts only active intervals and does not restart an already running interval", () => {
  let now = 0;
  const clock = foregroundStudyClock(() => now);
  clock.setActive(true);
  now = 1500;
  clock.setActive(true);
  now = 3000;
  clock.setActive(false);
  now = 63_000;
  assert.equal(clock.elapsed(), 3000);
  clock.setActive(true);
  now = 64_200;
  assert.equal(clock.elapsed(), 4200);
});
