import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { POST as report } from "../src/app/api/v1/content-issues/route.ts";
import { POST as review } from "../src/app/api/v1/formal-review/route.ts";
import { POST as study } from "../src/app/api/v1/n4-study/route.ts";
import type { N4StudyState } from "../src/domain/n4-study-session.ts";
import { Accounts } from "../src/server/accounts.ts";
import { getDatabase } from "../src/server/database.ts";
import { recordFormalStudyEncounter, saveFormalStudySession } from "../src/server/formal-study-store.ts";

test("正式课及统一复习的报错使用本人当前会话中保存的卡、题、课次和内容版本", async (context) => {
  const directory = mkdtempSync(join(tmpdir(), "curve-content-issues-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  process.env.CURVE_DB_PATH = ":memory:";
  process.env.CURVE_CONTENT_SCOPE = "trial";
  process.env.CURVE_N4_CONTENT_DIR = directory;

  const question = { id: "reading", cardId: "card", kind: "reading", prompt: "读法？", accepted: ["ほん"],
    feedback: "ほん", item: "w.本.1", dimension: "读音" };
  const lessons = [{ id: "lesson", title: "课次", cards: [{ id: "card", kind: "vocabulary", title: "本", explanation: "书",
    examples: [{ text: "本です。", reading: "ほんです。", meaning: "是书。" }] }], questions: [question] }];
  const publish = (version: string) => writeFileSync(join(directory, "course.json"), JSON.stringify({
    format: 1, audio: {}, course: { version, modules: [{ id: "module", title: "测试", lessons }] },
  }));
  publish("fixture-v1");
  const database = getDatabase();
  const accounts = new Accounts(database);
  const register = (username: string) => accounts.register({ username, password: "report-fixture-password",
    inviteCode: accounts.createInvite() });
  const learner = register("formal-reporter");
  const another = register("other-formal-reporter");
  for (const { userId } of [learner, another]) {
    accounts.saveProfile(userId, { goals: [], minutes: 10, domains: [], startingLevel: "N4" });
  }
  function request(path: string, body: object, token?: string) {
    const headers = new Headers({ "content-type": "application/json" });
    if (token) headers.set("cookie", `curve_session=${token}`);
    return new Request(`http://curve.test/api/v1/${path}`, { method: "POST", headers, body: JSON.stringify(body) });
  }
  const opening = await study(request("n4-study", { action: "start", lessonId: "lesson" }, learner.token));
  assert.equal(opening.status, 200);
  const session = (await opening.json() as N4StudyState).session!;
  const issue = { scope: "N4", sessionId: session.id, stepId: session.step.id, kind: "text" };
  const submit = (body: object) => report(request("content-issues", body, learner.token));
  assert.equal((await report(request("content-issues", issue))).status, 401);
  assert.equal((await report(request("content-issues", issue, another.token))).status, 409);
  assert.equal((await submit({ ...issue, scope: "N1" })).status, 404);
  assert.equal((await submit({ ...issue, contentVersion: "spoofed" })).status, 400);
  assert.equal((await submit({ ...issue, stepId: randomUUID() })).status, 409);

  publish("course-updated");
  const saved = await submit({ ...issue, note: " 解释有误 " });
  assert.equal(saved.status, 201);
  assert.equal(saved.headers.get("cache-control"), "no-store");
  assert.deepEqual(await saved.json(), { saved: true });
  assert.equal((await submit({ ...issue, note: "不覆盖原说明" })).status, 200);
  const next = await study(request("n4-study", { action: "next", sessionId: session.id, stepId: session.step.id }, learner.token));
  assert.equal(next.status, 200);
  const practice = (await next.json() as N4StudyState).session!.step;
  assert.equal(practice.kind, "question");
  assert.equal((await submit(issue)).status, 409);
  const submitted = " ほん ";
  const answer = await study(request("n4-study", { action: "answer", sessionId: session.id, stepId: practice.id,
    attemptId: randomUUID(), answer: submitted, elapsedMs: 400 }, learner.token));
  assert.equal(answer.status, 200);
  const graded = (await answer.json() as N4StudyState).session!.step;
  assert.ok(graded.kind === "question" && graded.feedback?.correct);
  const input = { submitted, draft: "ほん！" };
  assert.equal((await submit({ ...issue, stepId: practice.id, input })).status, 201);
  const savedContext = JSON.parse(String(database.prepare("SELECT context_json FROM formal_content_issue_reports WHERE id = 2").get()?.context_json));
  assert.deepEqual(savedContext.step, graded);
  assert.equal(savedContext.contentVersion, "fixture-v1");
  assert.deepEqual(savedContext.input, input);

  recordFormalStudyEncounter(database, { userId: another.userId, level: "N4", targetId: "card", lessonId: "lesson",
    occurredAt: new Date().toISOString() });
  const reviewOpening = await review(request("formal-review", { action: "review" }, another.token));
  assert.equal(reviewOpening.status, 200);
  const plannedReview = (await reviewOpening.json() as N4StudyState).session!;
  assert.ok(plannedReview.step.kind === "card" && plannedReview.step.reviewPreview);
  assert.equal((await report(request("content-issues", { scope: "review", sessionId: plannedReview.id, stepId: plannedReview.step.id,
    kind: "text" }, another.token))).status, 201);

  const reviewSessionId = randomUUID();
  const reviewStepId = randomUUID();
  saveFormalStudySession(database, learner.userId, "review", { id: reviewSessionId, day: null, cursor: 0, feedback: null,
    plan: JSON.stringify({ version: "formal-review", mode: "review", title: "今日复习", steps: [{
      id: reviewStepId, kind: "question", question: { ...question, level: "N3", contentVersion: "n3-original",
        lessonId: "n3-lesson",
      },
    }] }),
  });
  assert.equal((await submit({ scope: "review", sessionId: reviewSessionId, stepId: reviewStepId, kind: "audio" })).status, 201);

  const rows = database.prepare(`
    SELECT level, content_version, lesson_id, card_id, question_id, kind, note FROM formal_content_issue_reports ORDER BY id
  `).all().map((row) => ({ ...row }));
  assert.deepEqual(rows, [
    { level: "N4", content_version: "fixture-v1", lesson_id: "lesson", card_id: "card", question_id: null,
      kind: "text", note: "解释有误" },
    { level: "N4", content_version: "fixture-v1", lesson_id: "lesson", card_id: "card", question_id: "reading",
      kind: "text", note: "" },
    { level: "N4", content_version: "course-updated", lesson_id: "lesson", card_id: "card", question_id: null,
      kind: "text", note: "" },
    { level: "N3", content_version: "n3-original", lesson_id: "n3-lesson", card_id: "card", question_id: "reading",
      kind: "audio", note: "" },
  ]);
});
