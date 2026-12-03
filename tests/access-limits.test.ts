import assert from "node:assert/strict";
import test from "node:test";
import { AccessLimits, RateLimitError } from "../src/server/access-limits.ts";
import { route } from "../src/server/http.ts";

function rejectsWithWait(work: () => void, seconds: number) {
  assert.throws(work, (error) => error instanceof RateLimitError && error.retryAfter === seconds);
}

test("learning traffic allows short bursts and refills each account independently", () => {
  let now = 0;
  const limits = new AccessLimits(() => now);
  for (let i = 0; i < 12; i++) limits.checkApi("learner");
  rejectsWithWait(() => limits.checkApi("learner"), 1);
  limits.checkApi("another-learner");
  limits.checkAudioRequest("learner");
  now = 999;
  rejectsWithWait(() => limits.checkApi("learner"), 1);
  now = 1000;
  limits.checkApi("learner");
  rejectsWithWait(() => limits.checkApi("learner"), 1);
});

test("audio limits new recordings across a rolling window while allowing replays and HEAD", () => {
  let now = 0;
  const limits = new AccessLimits(() => now);
  for (let i = 0; i < 24; i++) limits.checkAudioAsset("learner", `audio-${i}`, "GET");
  now = 59_001;
  limits.checkAudioAsset("learner", "audio-0", "GET");
  limits.checkAudioAsset("learner", "new-audio", "HEAD");
  rejectsWithWait(() => limits.checkAudioAsset("learner", "new-audio", "GET"), 1);
  limits.checkAudioAsset("another-learner", "new-audio", "GET");
  now = 60_000;
  limits.checkAudioAsset("learner", "new-audio", "GET");
});

test("repeated audio requests still have their own burst ceiling", () => {
  let now = 0;
  const limits = new AccessLimits(() => now);
  for (let i = 0; i < 48; i++) limits.checkAudioRequest("learner");
  rejectsWithWait(() => limits.checkAudioRequest("learner"), 1);
  limits.checkApi("learner");
  now = 334;
  limits.checkAudioRequest("learner");
});

test("source limit applies independently of account limits", () => {
  const limits = new AccessLimits(() => 0);
  for (let i = 0; i < 120; i++) limits.checkSource("192.0.2.1");
  rejectsWithWait(() => limits.checkSource("192.0.2.1"), 1);
  limits.checkSource("192.0.2.2");
});

test("the HTTP adapter returns an uncached 429 with the wait and respects HEAD", async () => {
  const hit = route((_request: Request) => { throw new RateLimitError("请稍后再试。", 42); });
  const response = await hit(new Request("http://localhost/api/v1/starter"));
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("Retry-After"), "42");
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await response.json(), { error: "请稍后再试。" });

  const head = await hit(new Request("http://localhost/audio/n5/audio.mp3", { method: "HEAD" }));
  assert.equal(head.status, 429);
  assert.equal(head.headers.get("Retry-After"), "42");
  assert.equal(await head.text(), "");
});
