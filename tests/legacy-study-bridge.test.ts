import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { openDatabase } from "../src/server/database.ts";

test("过渡版可以在生产回退时启动已退役桥接的 v16 数据库", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "curve-no-bridge-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, "curve.sqlite");
  const before = openDatabase(path);
  before.exec("DROP TABLE learner_event_log; PRAGMA user_version = 16");
  before.close();

  using after = openDatabase(path);
  assert.equal(after.prepare("PRAGMA user_version").get()?.user_version, 16);
  assert.equal(after.prepare("PRAGMA quick_check").get()?.quick_check, "ok");
});
