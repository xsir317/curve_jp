import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { POST as starterCourse } from "../src/app/api/starter/route.ts";
import { GET } from "../src/app/audio/[category]/[file]/route.ts";
import { loadContent } from "../src/content/load.ts";
import { writeN5AudioPackage } from "../src/content/n5-audio-package.ts";
import { bindReviewedN5Reference, ReviewedN5ReferenceSchema } from "../src/content/n5-reviewed-reference.ts";
import { writeN5TeachingSnapshot } from "../src/content/n5-teaching-db.ts";
import { Accounts } from "../src/server/accounts.ts";
import { getDatabase } from "../src/server/database.ts";
import { appendLearnerMilestone } from "../src/server/learner-events.ts";

test("已审 N5 概念示例录音只有学习内容已解锁时才可播放，固定听力仍受独立门控", async (context) => {
  const environment = { CURVE_CONTENT_SCOPE: process.env.CURVE_CONTENT_SCOPE, CURVE_N5_CONTENT_DIR: process.env.CURVE_N5_CONTENT_DIR,
    CURVE_DB_PATH: process.env.CURVE_DB_PATH };
  context.after(() => {
    for (const [key, value] of Object.entries(environment)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  process.env.CURVE_CONTENT_SCOPE = "trial";
  process.env.CURVE_DB_PATH = ":memory:";
  delete process.env.CURVE_N5_CONTENT_DIR;
  const root = mkdtempSync(join(tmpdir(), "curve-n5-reference-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const audioRoot = join(root, "recordings");
  mkdirSync(audioRoot);
  const directory = join(root, "bundle");
  const quantity = { id: "s.n5.qd.003", text: "卵はいくつですか？", reading: "たまごはいくつですか？",
    spoken: "たまごわいくつですか？", zh: "鸡蛋要几个？" };
  const passage = { id: "s.n5.full.m.009", title: "教室标题", kind: "dialogue", text: "部屋に本があります。",
    reading: "へやにほんがあります。", zh: "房间里有书。", focus: ["位置"],
    checks: [{ prompt: "房间里有什么？", accepted: ["书"], options: ["书", "橡皮"] }],
    production: { prompt: "写出中译", accepted: ["房间里有书。"] } };
  const lesson = { id: "starter.04", title: "复习", track: "starter", targets: [{ form: "本", reading: "ほん" }],
    grammar: ["ni-location"], dialogue: [
      { ...passage, id: "s.n5.m2.04.a", speaker: "A" },
      { ...quantity, id: "s.n5.m2.04.b", ref: quantity.id, speaker: "B" },
    ].map(({ id, text, reading, zh, speaker, ...row }) =>
      ({ id, text, reading, zh, speaker, ...("ref" in row && { ref: row.ref }) })),
    dictation: "s.n5.m2.04.a", practice: { ...quantity, id: "s.n5.m2.04.practice", ref: quantity.id,
      prompt: "问鸡蛋要几个", accepted: [quantity.text, quantity.reading] } };
  const conceptExample = { id: "s.n5.c.count.01", text: "本は何冊ですか。", reading: "ほんはなんさつですか。", zh: "书有几本？" };
  const concept = { id: "c.助数词", title: "数量", kind: "pattern", body: "请先看例句。",
    covers: ["w.本.1"], trigger: { type: "after_examples", stage: "starter", min: 1 },
    examples: [{ ref: quantity.id }, conceptExample], checks: [{ prompt: "多少？", accepted: ["いくつ"] }], sources: ["https://example.test"] };
  const source = "review.md";
  const proof = { reviewVersion: "b".repeat(16), source, note: "通过" };
  const rows = [
    { ...proof, kind: "quantity", id: quantity.id, content: quantity, audio: [quantity] },
    { ...proof, kind: "material", id: passage.id, content: passage, audio: [passage] },
    { ...proof, kind: "concept", id: concept.id, content: concept, audio: [conceptExample] },
    { ...proof, kind: "starter", id: lesson.id, content: lesson, audio: [lesson.dialogue[0], quantity] },
  ];
  const recordings = [quantity, passage, lesson.dialogue[0], conceptExample].map(({ id, text, reading }, index) => {
    const relativePath = index + ".mp3";
    const bytes = "reviewed test bytes " + index;
    writeFileSync(join(audioRoot, relativePath), bytes);
    return { id, number: "00" + (index + 1), source: text, reading, relativePath,
      sha256: createHash("sha256").update(bytes).digest("hex"), voice: "fixture", note: "" };
  });
  const manifest = writeN5AudioPackage({ directory, audioRoot, rows, recordings });
  const catalog = loadContent();
  const needed = [{ id: "w.卵.1", form: "卵", reading: "たまご" }, { id: "w.いくつ.1", form: "いくつ", reading: "いくつ" }];
  const word = catalog.knowledgePoints.find((row) => row.type === "word");
  assert.ok(word);
  for (const item of needed) {
    if (!catalog.knowledgePoints.some(({ id }) => id === item.id)) catalog.knowledgePoints.push({ ...word, ...item });
  }

  const resolved = bindReviewedN5Reference(catalog, directory);
  const reference = ReviewedN5ReferenceSchema.parse(resolved.n5Reference);
  assert.deepEqual(reference.concepts[0].content, concept);
  assert.deepEqual(reference.materials[0].content, passage);
  assert.deepEqual(reference.starter[0].content, lesson);
  assert.deepEqual(reference.quantities[0].content, quantity);
  assert.equal(reference.quantities[0].review.version, proof.reviewVersion);
  assert.equal(reference.quantities[0].recordings[0].asset.id, quantity.id);
  assert.deepEqual(new Set(reference.starter[0].recordings.map(({ asset }) => asset.id)), new Set([lesson.dialogue[0].id, quantity.id]));
  assert.equal(reference.materials[0].recordings[0].asset.id, passage.id);
  assert.equal(resolved.materials.some(({ id }) => id === passage.id), false);
  const example = resolved.materials.find(({ id }) => id === quantity.id);
  assert.equal(example?.audio, "audio/n5review/" + recordings[0].sha256 + ".mp3");
  assert.ok(example?.items.includes("w.卵.1"));
  assert.equal(catalog.materials.some(({ id }) => id === quantity.id), false);

  const teaching = join(root, "teaching");
  cpSync(directory, teaching, { recursive: true });
  const databasePath = join(teaching, manifest.database.file);
  const database = new DatabaseSync(databasePath);
  // Bind the mounted recording to a dialogue available in this small course fixture.
  const unlockedDialogue = resolved.materials.find(({ id }) => id === resolved.starterLessons[0].dialogue[0]);
  assert.ok(unlockedDialogue);
  unlockedDialogue.audio = reference.concepts[0].recordings[0].audio;
  writeN5TeachingSnapshot(database, { text: manifest.textBatch.version, audio: manifest.audioBatch.version }, resolved);
  database.close();
  const sha256 = createHash("sha256").update(readFileSync(databasePath)).digest("hex");
  writeFileSync(join(teaching, "manifest.json"), JSON.stringify({ ...manifest, database: { ...manifest.database, sha256 } }));
  process.env.CURVE_N5_CONTENT_DIR = teaching;
  const fetchAudio = async (digest: string, cookie?: string) => {
    const file = `${digest}.mp3`;
    const request = new Request(`http://curve.test/audio/n5review/${file}`, { headers: cookie ? { cookie } : undefined });
    return GET(request, { params: Promise.resolve({ category: "n5review", file }) });
  };
  const digest = recordings[3].sha256;
  assert.equal((await fetchAudio(digest)).status, 401);
  assert.equal((await fetchAudio(recordings[1].sha256)).status, 404);
  const learners = getDatabase();
  const accounts = new Accounts(learners);
  const learner = accounts.register({ username: "reference-audio-learner", password: "reference-audio-secret", inviteCode: accounts.createInvite() });
  accounts.saveProfile(learner.userId, { goals: ["jlpt"], minutes: 20, domains: [] });
  const cookie = `curve_session=${learner.token}`;
  assert.equal((await fetchAudio(digest, cookie)).status, 404);
  appendLearnerMilestone(learners, { userId: learner.userId, kind: "exit_passed", targetId: "fixture-exit", occurredAt: new Date().toISOString() });
  const started = await starterCourse(new Request("http://curve.test/api/starter", {
    method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ action: "start" }),
  }));
  assert.equal(started.status, 200);
  const conceptAudio = await fetchAudio(digest, cookie);
  assert.equal(conceptAudio.status, 200);
  assert.equal(conceptAudio.headers.get("cache-control"), "private, no-store");
  assert.equal(await conceptAudio.text(), "reviewed test bytes 3");
  assert.equal((await fetchAudio(recordings[1].sha256, cookie)).status, 404);
});
