import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { test, type TestContext } from "node:test";

const activeName = "media-recommendations.json";
const work = {
  id: "media-publication-example",
  titleZh: "测试影视推荐",
  titleJa: "テスト",
  format: "series",
  medium: "live-action",
  tags: ["日常"],
  description: "测试影视清单。",
  viewingStatus: "watched",
};

function fixture(context: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "curve-media-publication-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const directory = join(root, "media");
  mkdirSync(directory);
  const active = join(directory, activeName);
  const staged = join(root, "staged.json");

  function invoke(action: string, source: string) {
    return spawnSync(process.execPath, ["tools/publish-media-catalog.ts", action, directory, source], { encoding: "utf8" });
  }

  return { active, directory, staged, invoke };
}

const sha256 = (bytes: string) => createHash("sha256").update(bytes).digest("hex");

test("发布保留精确 JSON 版本，并可用上一版的 SHA-256 回退", (context) => {
  const { active, directory, staged, invoke } = fixture(context);
  const first = JSON.stringify([work]) + "\n";
  const second = JSON.stringify([{ ...work, titleZh: "更新后的推荐" }], null, 2) + "\n";

  writeFileSync(staged, first);
  const bootstrap = invoke("publish", staged);
  assert.equal(bootstrap.status, 0, bootstrap.stderr);
  assert.deepEqual(JSON.parse(bootstrap.stdout), { sha256: sha256(first), previousSha256: null, works: 1 });
  assert.equal(readFileSync(active, "utf8"), first);

  writeFileSync(staged, second);
  const next = invoke("publish", staged);
  assert.equal(next.status, 0, next.stderr);
  assert.deepEqual(JSON.parse(next.stdout), { sha256: sha256(second), previousSha256: sha256(first), works: 1 });
  assert.equal(readFileSync(active, "utf8"), second);
  assert.equal(readFileSync(join(directory, "revisions", `${sha256(first)}.json`), "utf8"), first);

  const restore = invoke("rollback", sha256(first));
  assert.equal(restore.status, 0, restore.stderr);
  assert.deepEqual(JSON.parse(restore.stdout), { sha256: sha256(first), previousSha256: sha256(second), works: 1 });
  assert.equal(readFileSync(active, "utf8"), first);
});

test("无效候选、被改写的归档和同时发布均保留当前清单", (context) => {
  const { active, directory, staged, invoke } = fixture(context);
  const current = JSON.stringify([work]);
  writeFileSync(staged, current);
  const bootstrap = invoke("publish", staged);
  assert.equal(bootstrap.status, 0, bootstrap.stderr);

  writeFileSync(staged, JSON.stringify([work, work]));
  assert.notEqual(invoke("publish", staged).status, 0);
  assert.equal(readFileSync(active, "utf8"), current);

  const next = JSON.stringify([{ ...work, titleZh: "另一版" }]);
  writeFileSync(staged, next);
  const published = invoke("publish", staged);
  assert.equal(published.status, 0, published.stderr);
  writeFileSync(join(directory, "revisions", `${sha256(current)}.json`), next);
  assert.notEqual(invoke("rollback", sha256(current)).status, 0);
  assert.equal(readFileSync(active, "utf8"), next);

  mkdirSync(join(directory, ".publish-lock"));
  writeFileSync(staged, current);
  assert.notEqual(invoke("publish", staged).status, 0);
  assert.equal(readFileSync(active, "utf8"), next);
});
