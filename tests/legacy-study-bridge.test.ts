import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { openDatabase } from "../src/server/database.ts";

test("已退役桥接的 v16 学员库可重新打开", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "curve-no-bridge-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, "curve.sqlite");
  const before = openDatabase(path);
  assert.equal(before.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'learner_event_log'").get(), undefined);
  before.close();

  using after = openDatabase(path);
  assert.equal(after.prepare("PRAGMA user_version").get()?.user_version, 16);
  assert.equal(after.prepare("PRAGMA quick_check").get()?.quick_check, "ok");
});
