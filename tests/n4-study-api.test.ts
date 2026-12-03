import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { GET as GETAudio, HEAD as HEADAudio } from "../src/app/api/n4-study/audio/[asset]/route.ts";
import { GET, POST } from "../src/app/api/v1/n4-study/route.ts";
import type { N4StudyState } from "../src/domain/n4-study-session.ts";
import { Accounts } from "../src/server/accounts.ts";
import { getDatabase } from "../src/server/database.ts";
import { readLearnerEvents } from "../src/server/learner-events.ts";

test("N4 接口隔离试用范围、账号与后续课程，并支持播放当前录音的分段加载", async (context) => {
  const directory = mkdtempSync(join(tmpdir(), "curve-n4-api-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  process.env.CURVE_DB_PATH = ":memory:";
  process.env.CURVE_CONTENT_SCOPE = "published";
  process.env.CURVE_N4_CONTENT_DIR = directory;
  const sha = "a".repeat(64);
  const audio = "n4.word.v001";
  mkdirSync(join(directory, "audio"));
  writeFileSync(join(directory, "audio", `${sha}.mp3`), "beforeafter");
  const card = { id: "card", kind: "vocabulary", title: "語", explanation: "词语", audio,
    examples: [{ text: "日本語", reading: "にほんご", meaning: "日语", audio }] };
  const question = { id: "question", cardId: "card", kind: "reading", prompt: "写出词的读法。", accepted: ["ご"],
    feedback: "音读是「ご」。", item: "w.語.1", dimension: "读音", audio };
  const lessons = ["one", "two"].map((id) => ({ id, title: id, cards: [card], questions: [question] }));
  const writeCourse = (version: string, hash: string) => {
    writeFileSync(join(directory, "course-next.json"), JSON.stringify({ format: 1, audio: { [audio]: hash },
      course: { version, modules: [{ id: "module", title: "模块", lessons }] } }));
    renameSync(join(directory, "course-next.json"), join(directory, "course.json"));
  };
  writeCourse("fixture", sha);

  const accounts = new Accounts(getDatabase());
  const { userId, token } = accounts.register({ username: "n4-test", password: "n4-test-password", inviteCode: accounts.createInvite() });
  const other = accounts.register({ username: "n4-other", password: "n4-other-password", inviteCode: accounts.createInvite() });
  const profile = { goals: ["jlpt"], domains: [], minutes: 10 };
  const cookie = (value: string) => ({ cookie: `curve_session=${value}` });
  const endpoint = "http://curve.test/api/v1/n4-study";
  const post = (body: object, origin = "http://curve.test") => POST(new Request(endpoint, { method: "POST",
    headers: { ...cookie(token), origin, "content-type": "application/json" }, body: JSON.stringify(body),
  }));
  const get = () => GET(new Request(endpoint, { headers: cookie(token) }));

  assert.equal((await GET(new Request(endpoint))).status, 401);
  assert.equal((await get()).status, 409);
  accounts.saveProfile(userId, profile);
  accounts.saveProfile(other.userId, profile);
  const locked = await get();
  assert.equal(locked.headers.get("cache-control"), "no-store");
  assert.equal((await locked.json() as N4StudyState).phase, "locked");
  assert.equal((await post({ action: "start", lessonId: "one" })).status, 404);
  process.env.CURVE_CONTENT_SCOPE = "trial";
  assert.equal((await post({ action: "start", lessonId: "two" })).status, 409);
  assert.equal((await post({ action: "start", lessonId: "one" }, "https://other.test")).status, 403);
  const started = await post({ action: "start", lessonId: "one" });
  assert.equal(started.status, 200);
  const session = (await started.json() as N4StudyState).session!;
  assert.equal(session.step.kind, "card");
  const url = new URL(session.step.card.audio!, endpoint);
  const audioParams = { params: Promise.resolve({ asset: url.pathname.split("/").at(-1)! }) };
  assert.equal((await GETAudio(new Request(url), audioParams)).status, 401);
  assert.equal((await GETAudio(new Request(url, { headers: cookie(other.token) }), audioParams)).status, 404);
  const response = await GETAudio(new Request(url, { headers: { ...cookie(token), range: "bytes=0-5" } }), audioParams);
  assert.equal(response.status, 206);
  assert.equal(response.headers.get("content-range"), "bytes 0-5/11");
  assert.equal(await response.text(), "before");
  const head = await HEADAudio(new Request(url, { method: "HEAD", headers: cookie(token) }), audioParams);
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("content-length"), "11");
  assert.equal(await head.text(), "");

  const updatedSha = "b".repeat(64);
  writeFileSync(join(directory, "audio", `${updatedSha}.mp3`), "changed");
  writeCourse("updated", updatedSha);
  const resumed = await GETAudio(new Request(url, { headers: cookie(token) }), audioParams);
  assert.equal(await resumed.text(), "beforeafter", "更新挂载包后，正在学的步骤继续使用原版录音。");

  const stepResponse = await post({ action: "next", sessionId: session.id, stepId: session.step.id });
  const step = (await stepResponse.json() as N4StudyState).session!.step;
  assert.equal(step.kind, "question");
  assert.equal((await GETAudio(new Request(url, { headers: cookie(token) }), audioParams)).status, 404);
  const answer = { action: "answer", sessionId: session.id, stepId: step.id, answer: "go", elapsedMs: 300 };
  assert.equal((await post({ ...answer, attemptId: "invalid" })).status, 400);
  const graded = await post({ ...answer, attemptId: randomUUID() });
  const answered = (await graded.json() as N4StudyState).session!.step;
  assert.equal(answered.kind, "question");
  assert.equal(answered.feedback?.correct, true);
  const attempt = readLearnerEvents(getDatabase(), userId).find(({ kind }) => kind === "attempt");
  assert.ok(attempt?.kind === "attempt");
  assert.equal(attempt.contentVersion, "fixture");
  assert.deepEqual(attempt.audioVersions, [sha]);
  const completed = await post({ action: "next", sessionId: session.id, stepId: step.id });
  assert.equal((await completed.json() as N4StudyState).modules[0]?.lessons[1]?.status, "ready");
});
