import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { GET, HEAD } from "../src/app/api/study/audio/[question]/route.ts";
import { Accounts } from "../src/server/accounts.ts";
import { getDatabase } from "../src/server/database.ts";
import { readLearnerEvents } from "../src/server/learner-events.ts";
import { getLearningCycle } from "../src/server/learning.ts";

test("假名作答记录成功交付的音频版本，试听失败、HEAD 和他人请求不产生播放证据", async () => {
  process.env.CURVE_DB_PATH = ":memory:";
  const database = getDatabase();
  const accounts = new Accounts(database);
  const cycle = getLearningCycle();
  function learner(username: string) {
    return accounts.register({ username, password: "test-local-password", inviteCode: accounts.createInvite() });
  }
  const first = learner("audio-learner");
  const second = learner("audio-other");

  function startListening(userId: string) {
    const learn = cycle.start(userId, 1).lesson?.question;
    assert.equal(learn?.kind, "learn");
    const read = cycle.answer(userId, 1, learn.id, "", 20).state.lesson?.question;
    assert.equal(read?.kind, "read");
    assert.ok(read.prompt);
    const listen = cycle.answer(userId, 1, read.id, read.prompt, 50).state.lesson?.question;
    assert.equal(listen?.kind, "listen");
    return listen.id;
  }

  function request(token: string, question: string, method = "GET", range?: string) {
    const headers = new Headers({ cookie: `curve_session=${token}` });
    if (range) headers.set("range", range);
    return new Request(`http://curve.test/api/study/audio/${question}`, { method, headers });
  }
  function attempt(userId: string, attemptId: string) {
    const event = readLearnerEvents(database, userId).find(
      (event) => event.kind === "attempt" && event.attemptId === attemptId,
    );
    assert.equal(event?.kind, "attempt");
    return event;
  }

  const question = startListening(first.userId);
  const context = { params: Promise.resolve({ question }) };
  assert.equal((await GET(request(second.token, question), context)).status, 404);
  const audio = await GET(request(first.token, question), context);
  assert.equal(audio.status, 200);
  const delivered = createHash("sha256").update(Buffer.from(await audio.arrayBuffer())).digest("hex");
  const partial = await GET(request(first.token, question, "GET", "bytes=0-6"), context);
  assert.equal(partial.status, 206);
  const revisedAudio = Buffer.from("same question after an audio revision");
  cycle.recordAudioDelivery(first.userId, question, revisedAudio);
  cycle.answer(first.userId, 1, question, "あ", 100);
  const answered = attempt(first.userId, question);
  assert.match(answered.contentVersion ?? "", /^[a-f0-9]{64}$/);
  assert.deepEqual(answered.audioVersions, [delivered, createHash("sha256").update(revisedAudio).digest("hex")]);
  assert.equal((await GET(request(first.token, question), context)).status, 200);
  assert.equal(database.prepare("SELECT count(*) AS total FROM kana_audio_deliveries").get()?.total, 0);

  const unheard = startListening(second.userId);
  const otherContext = { params: Promise.resolve({ question: unheard }) };
  assert.equal((await HEAD(request(second.token, unheard, "HEAD"), otherContext)).status, 200);
  assert.equal((await GET(request(second.token, unheard, "GET", "bytes=9999999-"), otherContext)).status, 416);
  cycle.answer(second.userId, 1, unheard, "あ", 100);
  assert.deepEqual(attempt(second.userId, unheard).audioVersions, []);
});
