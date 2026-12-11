import assert from "node:assert/strict";
import test from "node:test";
import nextConfig from "../next.config.mjs";

test("Turbopack skips the persistent development cache to avoid reload loops after restart", () => {
  assert.equal(nextConfig.experimental?.turbopackFileSystemCacheForDev, false);
});
