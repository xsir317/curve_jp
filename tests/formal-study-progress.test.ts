import assert from "node:assert/strict";
import test from "node:test";
import { GET } from "../src/app/api/v1/progress/route.ts";
import r1 from "../content-archive/n3/manifest-r1.json" with { type: "json" };
import type { MasteryDimension } from "../src/domain/content.ts";
import type { LearningOverviewResult } from "../src/domain/study.ts";
import { Accounts } from "../src/server/accounts.ts";
import { getDatabase } from "../src/server/database.ts";
import { appendStudyAttempt } from "../src/server/learner-events.ts";
import { studyDay } from "../src/server/learning-activity.ts";

test("进度接口并列正式课的独立能力证据，只比较同一批已考过的知识点", async (context) => {
  const original = process.env.CURVE_DB_PATH;
  process.env.CURVE_DB_PATH = ":memory:";
  context.after(() => {
    if (original === undefined) delete process.env.CURVE_DB_PATH;
    else process.env.CURVE_DB_PATH = original;
  });
  const database = getDatabase();
  const accounts = new Accounts(database);
  const { token, userId } = accounts.register({
    username: "progress-learner", password: "local-test-password", inviteCode: accounts.createInvite(),
  });
  accounts.saveProfile(userId, { goals: ["jlpt"], domains: [], minutes: 10 });
  const now = new Date();
  const add = (source: "n3-study" | "n4-study" | "n5-study", item: string, dim: MasteryDimension,
    outcome: "pass" | "fail", questionId?: string, evidence: "strong" | "weak" = "strong") => {
    appendStudyAttempt(database, source, {
      userId, attemptId: `${item}:${dim}:${source}`, day: studyDay(now), sessionId: "progress-fixture", questionId,
      contentVersion: source === "n3-study" ? r1.version : undefined,
      reviewDue: false, submission: { kind: "typed", value: "sample" },
      evidence: { user: userId, item, dim, ts: now.toISOString(), outcome, evidence, modality: "typed" },
    });
  };
  for (const item of ["word.a", "word.b"]) {
    add("n5-study", item, "读音", "pass");
    add("n4-study", item, "产出", "fail");
  }
  add("n4-study", "word.a", "读音", "pass", "shared-reading");
  add("n5-study", "word.c", "听辨", "pass");
  add("n3-study", "w.n3.c18796bfd9", "知义", "pass", "n3-c18796bfd9-01");
  add("n3-study", "word.weak", "知义", "pass", "weak-gloss", "weak");

  const progress = await GET(new Request("http://curve.test/api/v1/progress", { headers: { cookie: `curve_session=${token}` } }));
  assert.equal(progress.status, 200);
  const result = await progress.json() as LearningOverviewResult;
  assert.deepEqual(result.formalStudy, {
    dimensions: [
      { dimension: "听辨", assessed: 1, mastered: 1 },
      { dimension: "知义", assessed: 1, mastered: 1 },
      { dimension: "读音", assessed: 2, mastered: 2 },
      { dimension: "产出", assessed: 2, mastered: 0 },
    ],
    comparison: { strength: "读音", weakness: "产出", comparable: 2, fewer: 2 },
  });

  accounts.saveProfile(userId, { goals: ["jlpt"], domains: [], minutes: 10, changeStartingLevel: "N3" });
  const switched = await GET(new Request("http://curve.test/api/v1/progress", { headers: { cookie: `curve_session=${token}` } }));
  assert.equal(switched.status, 200);
  const scoped = await switched.json();
  assert.equal(scoped.formalStudyLevel, "N3");
  assert.equal(scoped.phases.starter, null);
  assert.deepEqual(scoped.formalStudy, { dimensions: [{ dimension: "知义", assessed: 1, mastered: 1 }] });

  accounts.saveProfile(userId, { goals: ["jlpt"], domains: [], minutes: 10, changeStartingLevel: "beginner" });
  const restored = await GET(new Request("http://curve.test/api/v1/progress", { headers: { cookie: `curve_session=${token}` } }));
  assert.equal(restored.status, 200);
  const beginner = await restored.json() as LearningOverviewResult;
  assert.equal(beginner.formalStudyLevel, undefined);
  assert.deepEqual(beginner.formalStudy, result.formalStudy);
});
