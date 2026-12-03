import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { POST as starterCourse } from "../src/app/api/starter/route.ts";
import { GET, HEAD } from "../src/app/audio/[category]/[file]/route.ts";
import type { StarterStudyState } from "../src/domain/study.ts";
import { checkAudioAccessRate } from "../src/server/access-limits.ts";
import { Accounts } from "../src/server/accounts.ts";
import { getDatabase } from "../src/server/database.ts";
import { appendLearnerMilestone } from "../src/server/learner-events.ts";

process.env.CURVE_CONTENT_SCOPE = "trial";
process.env.CURVE_DB_PATH = ":memory:";

function context(category: string, file: string) {
  return { params: Promise.resolve({ category, file }) };
}

test("网站根目录的五十音图录音可直接播放", async () => {
  for (const [category, file] of [["kana", "cosyvoice-u3042.mp3"], ["kana", "u3042.mp3"]]) {
    const response = await GET(new Request(`http://localhost/audio/${category}/${file}`), context(category, file));
    const expected = readFileSync(new URL(`../content/audio/${category}/${file}`, import.meta.url));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "audio/mpeg");
    assert.equal(response.headers.get("accept-ranges"), "bytes");
    assert.equal(response.headers.get("content-length"), String(expected.length));
    assert.match(response.headers.get("cache-control") ?? "", /^public\b/);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), expected);
  }
});

test("例句和辨音录音需要登录，本课的录音可以按历史地址分段读取", async () => {
  const db = getDatabase();
  const accounts = new Accounts(db);
  const learner = accounts.register({ username: "course-audio-learner", password: "course-audio-secret",
    inviteCode: accounts.createInvite() });
  accounts.saveProfile(learner.userId, { goals: ["jlpt"], minutes: 20, domains: [] });
  const cookie = `curve_session=${learner.token}`;
  const file = "s.starter.01.a.mp3";
  const request = (path: string, options?: RequestInit) => new Request(`http://curve.test${path}`, options);
  const path = `/audio/n5/${file}`;
  assert.equal((await GET(request(path), context("n5", file))).status, 401);
  assert.equal((await HEAD(request(path, { method: "HEAD" }), context("n5", file))).status, 401);
  const contrast = "cosyvoice-kd.gemination.01.1.mp3";
  assert.equal((await GET(request(`/audio/kana/${contrast}`), context("kana", contrast))).status, 401);
  assert.equal((await GET(request(path, { headers: { cookie } }), context("n5", file))).status, 404);

  appendLearnerMilestone(db, { userId: learner.userId, kind: "exit_passed", targetId: "fixture-exit", occurredAt: new Date().toISOString() });
  const started = await starterCourse(request("/api/starter", { method: "POST", headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ action: "start" }) }));
  assert.equal(started.status, 200);
  const { lesson } = await started.json() as StarterStudyState;
  assert.equal(lesson?.step.kind, "listen");
  const [address] = lesson.step.audio;
  const audioUrl = new URL(address, "http://curve.test");
  assert.equal(audioUrl.pathname, path);
  assert.ok(audioUrl.searchParams.get("v"));
  const response = await GET(request(address, { headers: { cookie, Range: "bytes=0-15" } }), context("n5", file));
  assert.equal(response.status, 206);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),
    readFileSync(new URL(`../content/audio/n5/${file}`, import.meta.url)).subarray(0, 16));
  const head = await HEAD(request(address, { method: "HEAD", headers: { cookie } }), context("n5", file));
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("cache-control"), "private, no-store");
  assert.equal((await head.arrayBuffer()).byteLength, 0);

  const futureLessonFile = "s.starter.02.a.mp3";
  assert.equal((await GET(request(`/audio/n5/${futureLessonFile}`, { headers: { cookie } }), context("n5", futureLessonFile))).status, 404);
});

test("促音示例仅在平假名课走到对应步骤后开放直链", async () => {
  const db = getDatabase();
  const accounts = new Accounts(db);
  const learner = accounts.register({ username: "kana-example-learner", password: "kana-example-secret",
    inviteCode: accounts.createInvite() });
  accounts.saveProfile(learner.userId, { goals: ["jlpt"], minutes: 20, domains: [] });
  const steps = [
    { id: "learn-fixture", kind: "learn", kana: "あ", item: "k.あ" },
    { id: "sokuon-fixture", kind: "learn", kana: "っ", sokuonPair: "kd.gemination.01" },
  ];
  db.prepare(`INSERT INTO learning_sessions (id, user_id, day, mode, steps_json, step_count)
    VALUES (?, ?, ?, 'daily', ?, ?)`).run("kana-audio-fixture", learner.userId, "2026-12-01", JSON.stringify(steps), steps.length);
  const file = "cosyvoice-kd.gemination.01.1.mp3";
  const request = () => new Request(`http://curve.test/audio/kana/${file}`,
    { headers: { cookie: `curve_session=${learner.token}` } });
  assert.equal((await GET(request(), context("kana", file))).status, 404);
  db.prepare("UPDATE learning_sessions SET cursor = 1 WHERE id = ?").run("kana-audio-fixture");
  const response = await GET(request(), context("kana", file));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
});

test("账号录音额度允许请求同一录音的不同分段，继续读取新录音返回 429", async () => {
  const db = getDatabase();
  const accounts = new Accounts(db);
  const learner = accounts.register({ username: "audio-quota-learner", password: "audio-quota-secret",
    inviteCode: accounts.createInvite() });
  accounts.saveProfile(learner.userId, { goals: ["jlpt"], minutes: 20, domains: [] });
  appendLearnerMilestone(db, { userId: learner.userId, kind: "exit_passed", targetId: "fixture-exit", occurredAt: new Date().toISOString() });
  const cookie = `curve_session=${learner.token}`;
  const started = await starterCourse(new Request("http://curve.test/api/starter", {
    method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ action: "start" }),
  }));
  assert.equal(started.status, 200);

  for (let index = 0; index < 23; index++) checkAudioAccessRate(learner.userId, `seen-${index}`, "GET");
  const first = "s.starter.01.a.mp3";
  const second = "s.starter.01.b.mp3";
  const audioRequest = (file: string, method = "GET", range = "bytes=0-15", query = "") =>
    new Request(`http://curve.test/audio/n5/${file}${query}`, { method, headers: { cookie, range } });
  assert.equal((await GET(audioRequest(first), context("n5", first))).status, 206);
  assert.equal((await HEAD(audioRequest(second, "HEAD"), context("n5", second))).status, 206);
  assert.equal((await GET(audioRequest(first, "GET", "bytes=16-23", "?v=other"), context("n5", first))).status, 206);
  const limited = await GET(audioRequest(second), context("n5", second));
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get("Retry-After")) > 0);
});

test("音频支持 HEAD 和单段 Range", async () => {
  const url = "http://localhost/audio/kana/cosyvoice-u3042.mp3";
  const file = context("kana", "cosyvoice-u3042.mp3");
  const expected = readFileSync(new URL("../content/audio/kana/cosyvoice-u3042.mp3", import.meta.url));

  const head = await HEAD(new Request(url, { method: "HEAD" }), file);
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("content-length"), String(expected.length));
  assert.equal((await head.arrayBuffer()).byteLength, 0);

  const part = await GET(new Request(url, { headers: { Range: "bytes=4-7" } }), file);
  assert.equal(part.status, 206);
  assert.equal(part.headers.get("content-range"), `bytes 4-7/${expected.length}`);
  assert.equal(part.headers.get("content-length"), "4");
  assert.deepEqual(Buffer.from(await part.arrayBuffer()), expected.subarray(4, 8));

  const invalid = await GET(new Request(url, { headers: { Range: `bytes=${expected.length}-` } }), file);
  assert.equal(invalid.status, 416);
  assert.equal(invalid.headers.get("content-range"), `bytes */${expected.length}`);
});

test("公开音频地址只读取允许的目录和 MP3 文件", async () => {
  for (const [category, file] of [
    ["kana", "missing.mp3"], ["n5", "vocabulary.json"], ["kana", "../n5/s.n5.w.001.mp3"],
    ["kana", String.raw`..\n5\s.n5.w.001.mp3`], ["..", "cosyvoice-u3042.mp3"],
  ]) {
    const response = await GET(new Request("http://localhost/audio/test"), context(category, file));
    assert.equal(response.status, 404, `${category}/${file}`);
  }
});
