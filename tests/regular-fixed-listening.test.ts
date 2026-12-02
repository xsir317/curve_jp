import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadContent } from "../src/content/load.ts";
import { matchesFixedRecording, readFixedListeningPilot, readMountedFixedListening, type FixedListeningContent } from "../src/content/fixed-listening.ts";
import { bindMountedListeningPreparation } from "../src/content/fixed-listening-preparation.ts";
import { writeN5AudioPackage } from "../src/content/n5-audio-package.ts";
import { Accounts } from "../src/server/accounts.ts";
import { openDatabase } from "../src/server/database.ts";
import { configuredFixedListening, FixedListening } from "../src/server/fixed-listening.ts";
import { appendLearnerMilestone, appendRegularLearnerEvent, readLearnerEvents } from "../src/server/learner-events.ts";

const catalog = loadContent();
const clock = () => new Date("2026-12-02T03:00:00Z");
const now = clock().toISOString();

test("固定录音只载入原文和录音指纹绑定的两份人工定稿", () => {
  const assets = readFixedListeningPilot();
  assert.deepEqual(assets.map(({ id, review }) => [id, review.number, review.textVersion, review.audioSha256]), [
    ["s.n5.full.m.007", "859", "a07f9fd20deeeec7", "35cc5fefabdcd3fe055ff669732852bae95a4109e0bed8c4fd356e59f1e91ff2"],
    ["s.n5.full.m.010", "862", "decfd1f34104eeb7", "b1d870d0eaafc4b4d52bcdd7dc56c0420fdcac7f979541f3f7af5bde4a2c8e65"],
  ]);
  assert.ok(assets.every(({ pendingMappings }) => pendingMappings.length > 0));
});

function setup(context: { after(fn: () => void): void }) {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  const accounts = new Accounts(database);
  const userId = accounts.register({ username: "fixed-a", password: "fixed-test-password", inviteCode: accounts.createInvite() }).userId;
  const other = accounts.register({ username: "fixed-b", password: "fixed-test-password", inviteCode: accounts.createInvite() }).userId;
  const donor = catalog.knowledgePoints.find((item) => item.type === "word");
  assert.ok(donor);
  const words = Array.from({ length: 150 }, (_, index) => ({ ...donor, id: "fixture.word." + index, form: "例" + index }));
  const additions = Array.from({ length: 22 }, (_, index) => ({ ...catalog.starterLessons[0],
    id: "starter." + String(index + 4).padStart(2, "0"), targets: index === 0 ? words.map(({ id }) => id) : [] }));
  const core = { ...catalog, knowledgePoints: [...catalog.knowledgePoints, ...words], starterLessons: [...catalog.starterLessons, ...additions] };
  const item = readFixedListeningPilot()[0];
  const fixture: FixedListeningContent = { ...item, prerequisites: [{ type: "word", itemId: "w.家族.1" }], pendingMappings: [] };
  const taught = { ...core, knowledgePoints: [...core.knowledgePoints, { ...donor, id: "w.家族.1", form: "家族" }] };
  for (const { id } of core.starterLessons) appendLearnerMilestone(database, { userId, kind: "starter_completed", targetId: id, occurredAt: now });
  appendLearnerMilestone(database, { userId, kind: "exit_passed", targetId: "hiragana-fixture-exit", occurredAt: now });

  function introduce() {
    appendRegularLearnerEvent(database, { userId, kind: "reading_introduced", targetId: "fixture-introduction",
      itemId: "w.家族.1", occurredAt: now, materialId: "fixture-learning" });
  }
  return { database, userId, other, core, taught, fixture, introduce };
}

test("固定听力需要试用开关、完整起步门槛、已映射且学过的有效知识点", (context) => {
  const { database, userId, other, core, taught, fixture, introduce } = setup(context);
  assert.equal(configuredFixedListening({ CURVE_CONTENT_SCOPE: "trial", CURVE_REGULAR_MATERIAL: "1" }), true);
  assert.equal(configuredFixedListening({ CURVE_CONTENT_SCOPE: "published", CURVE_REGULAR_MATERIAL: "1" }), false);
  assert.equal(configuredFixedListening({ CURVE_CONTENT_SCOPE: "trial" }), false);
  const eligible = new FixedListening(database, taught, [fixture], clock);
  assert.deepEqual(eligible.view(userId).materials, []);
  appendRegularLearnerEvent(database, { userId, kind: "reading_exposed", targetId: "fixture-exposure",
    itemId: "w.家族.1", occurredAt: now, materialId: "fixture-learning" });
  assert.deepEqual(eligible.view(userId).materials, []);
  introduce();
  assert.deepEqual(new FixedListening(database, core, [fixture], clock).view(userId).materials, []);
  assert.deepEqual(new FixedListening(database, taught, [{ ...fixture, pendingMappings: ["待建立词义"] }], clock).view(userId).materials, []);
  assert.deepEqual(new FixedListening(database, catalog, [fixture], clock).view(userId).materials, []);
  assert.deepEqual(eligible.view(other).materials, []);
  assert.equal(eligible.view(userId).materials[0].id, fixture.id);
});

test("正文须听完再主动查阅，播放记录按人和精确版本保存且幂等", async (context) => {
  const { database, userId, other, taught, fixture, introduce } = setup(context);
  introduce();
  const listening = new FixedListening(database, taught, [fixture], clock);
  const [card] = listening.view(userId).materials;
  assert.equal(card.playedAt, null);
  assert.ok(!("text" in card));
  assert.equal(listening.reveal(userId, fixture.id, card.version), null);
  assert.equal(await listening.audio(other, fixture.id, card.version), null);
  assert.equal(await listening.audio(userId, fixture.id, "stale"), null);
  const bytes = await listening.audio(userId, fixture.id, card.version);
  assert.ok(bytes && bytes.byteLength > 1000);
  assert.equal(matchesFixedRecording(bytes, fixture), true);
  bytes[0] ^= 1;
  assert.equal(matchesFixedRecording(bytes, fixture), false);

  assert.equal(listening.record(other, fixture.id, card.version), false);
  assert.equal(listening.record(userId, fixture.id, "stale"), false);
  assert.equal(listening.record(userId, fixture.id, card.version), true);
  assert.equal(listening.record(userId, fixture.id, card.version), true);
  const records = readLearnerEvents(database, userId).filter((event) => event.kind === "fixed_listening_played");
  assert.equal(records.length, 1);
  assert.equal(records[0].recordingVersion, card.version);
  assert.deepEqual(listening.reveal(userId, fixture.id, card.version), { text: fixture.text, reading: fixture.reading, zh: fixture.zh });
  assert.equal(listening.reveal(other, fixture.id, card.version), null);
  assert.equal(listening.view(userId).materials[0].playedAt, now);
  const revised = new FixedListening(database, taught, [{ ...fixture, review: { ...fixture.review, textVersion: "ffffffffffffffff" } }], clock);
  assert.equal(revised.view(userId).materials[0].playedAt, null);
  assert.equal(revised.reveal(userId, fixture.id, card.version), null);
});

test("挂载的已审听力跟随正文与录音版本，自查题在完成播放后才显示", async (context) => {
  const { database, userId, taught, introduce } = setup(context);
  introduce();
  const root = mkdtempSync(join(tmpdir(), "curve-fixed-listening-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const audioRoot = join(root, "review");
  mkdirSync(audioRoot);
  const directory = join(root, "package");
  const bytes = Buffer.from("approved fixed listening bytes");
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  writeFileSync(join(audioRoot, "859.mp3"), bytes);
  const clip = { id: "s.n5.full.m.007", text: "家族は四人です。", reading: "かぞくはよにんです。" };
  const checks = [{ prompt: "家里有几口人？", options: ["四人", "五人"], accepted: ["四人"] }];
  const production = { prompt: "改写成三人。", accepted: ["家族は三人です。", "かぞくはさんにんです。"] };
  const source = { ...clip, title: "家族", kind: "passage", zh: "家里有四口人。", checks, production };
  const row = { kind: "material", id: clip.id, source: "review.md", reviewVersion: "a07f9fd20deeeec7",
    note: "", content: source, audio: [clip] };
  const recording = { id: clip.id, number: "859", source: clip.text, reading: clip.reading, sha256,
    relativePath: "859.mp3", voice: "voice", note: "" };
  writeN5AudioPackage({ directory, audioRoot, rows: [row], recordings: [recording] });

  const mappings = [{ id: clip.id, words: ["w.家族.1"], grammar: [], pendingMappings: [] }];
  const materials = readMountedFixedListening(directory, mappings);
  assert.equal(materials[0].review.textVersion, row.reviewVersion);
  assert.equal(materials[0].review.audioSha256, sha256);
  const listening = new FixedListening(database, taught, materials, clock, directory);
  const [card] = listening.view(userId).materials;
  assert.ok(!("exercises" in card));
  assert.equal(listening.reveal(userId, card.id, card.version), null);
  assert.deepEqual(await listening.audio(userId, card.id, card.version), new Uint8Array(bytes));
  assert.equal(listening.record(userId, card.id, card.version), true);
  assert.deepEqual(listening.reveal(userId, card.id, card.version), {
    text: clip.text, reading: clip.reading, zh: source.zh, exercises: [...checks, production],
  });

  const wrong = join(root, "wrong");
  writeN5AudioPackage({ directory: wrong, audioRoot, rows: [{ ...row, content: { ...source, reading: "かぞくです。" } }],
    recordings: [recording] });
  assert.throws(() => readMountedFixedListening(wrong, mappings), /已审正文或读音/u);
});

test("听前预习采用已审词义，按有限选项确认后才解锁听力", (context) => {
  const { database, userId, other, taught, fixture } = setup(context);
  const root = mkdtempSync(join(tmpdir(), "curve-fixed-listening-preparation-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const audioRoot = join(root, "review");
  mkdirSync(audioRoot);
  const directory = join(root, "package");
  const bytes = Buffer.from("approved catalogue fixture");
  writeFileSync(join(audioRoot, "009.mp3"), bytes);
  const clip = { id: "s.n5.full.m.009", text: "教室にあります。", reading: "きょうしつにあります。" };
  const rows = [
    { kind: "material", id: clip.id, source: "review.md", reviewVersion: "0090000000000000",
      note: "", content: clip, audio: [clip] },
    ...[{ id: "w.教室.1", form: "教室", reading: "きょうしつ", meaning: "教室", usage: "在教室学习" },
      { id: "w.あの.1", form: "あの", reading: "あの", meaning: "那个（远称）", usage: "指离双方都较远的事物。" },
      { id: "w.黒い.1", form: "黒い", reading: "くろい", meaning: "黑色的", usage: "形容颜色" }]
      .map((content) => ({ kind: "vocabulary", id: content.id, source: "review.md", reviewVersion: "example",
        note: "", content: { ...content, examples: [{ text: clip.text, reading: clip.reading, zh: "在教室里。" }] }, audio: [] })),
  ];
  writeN5AudioPackage({ directory, audioRoot, rows, recordings: [{ id: clip.id, number: "009", source: clip.text,
    reading: clip.reading, sha256: createHash("sha256").update(bytes).digest("hex"), relativePath: "009.mp3", voice: "voice", note: "" }] });
  const catalog = bindMountedListeningPreparation(taught, directory);
  assert.ok(catalog.knowledgePoints.some(({ id }) => id === "w.あの.1"));
  assert.match(catalog.explanations.find(({ id }) => id === "exp.w.あの.1")!.body, /后面接名词/u);

  const material: FixedListeningContent = {
    ...fixture, id: clip.id, prerequisites: ["w.教室.1", "w.あの.1", "w.黒い.1"].map((itemId) => ({ type: "word", itemId })),
    exercises: [{ prompt: "在哪里？", accepted: ["教室"] }],
  };
  const listening = new FixedListening(database, catalog, [material], clock);
  assert.equal(listening.view(other).preparation, undefined);
  assert.equal(listening.prepare(other, "w.教室.1", 1), null);
  assert.deepEqual(listening.view(userId).preparation?.map(({ id }) => id), ["w.教室.1", "w.あの.1", "w.黒い.1"]);
  assert.deepEqual(listening.view(userId).materials, []);
  assert.equal(listening.prepare(userId, "w.不明.1", 1), null);
  assert.equal(listening.prepare(userId, "w.教室.1", 50), null);
  assert.equal(listening.prepare(userId, "w.教室.1", 0)?.correct, false);
  assert.ok(!readLearnerEvents(database, userId).some(({ kind }) => kind === "reading_introduced"));
  assert.equal(listening.prepare(userId, "w.教室.1", 1)?.correct, true);
  assert.equal(listening.prepare(userId, "w.教室.1", 1)?.correct, true);
  assert.deepEqual(listening.view(userId).materials, []);
  assert.equal(listening.prepare(userId, "w.あの.1", 2)?.correct, true);
  assert.deepEqual(listening.view(userId).materials, []);
  assert.equal(listening.prepare(userId, "w.黒い.1", 0)?.correct, true);
  const state = listening.view(userId);
  assert.equal(state.preparation, undefined);
  assert.equal(state.materials[0].id, clip.id);
  const introductions = readLearnerEvents(database, userId).filter((event) => event.kind === "reading_introduced");
  const choices = readLearnerEvents(database, userId).filter((event) => event.kind === "reading_answered");
  assert.deepEqual(choices.map(({ optionId, correct }) => [optionId, correct]), [
    ["0", false], ["1", true], ["2", true], ["0", true],
  ]);
  assert.deepEqual(introductions.map(({ itemId }) => itemId), ["w.教室.1", "w.あの.1", "w.黒い.1"]);

  const optional = { ...catalog.starterLessons[0], id: "starter.28", targets: ["w.黒い.1"] };
  for (const { id } of [...catalog.starterLessons, optional]) {
    appendLearnerMilestone(database, { userId: other, kind: "starter_completed", targetId: id, occurredAt: now });
  }
  appendLearnerMilestone(database, { userId: other, kind: "exit_passed", targetId: "hiragana-fixture-exit", occurredAt: now });
  const withOptional = { ...catalog, starterLessons: [...catalog.starterLessons, optional] };
  assert.deepEqual(new FixedListening(database, withOptional, [material], clock).view(other)
    .preparation?.map(({ id }) => id), ["w.教室.1", "w.あの.1"]);
});
