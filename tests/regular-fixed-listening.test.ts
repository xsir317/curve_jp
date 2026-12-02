import assert from "node:assert/strict";
import { test } from "node:test";
import { loadContent } from "../src/content/load.ts";
import { matchesFixedRecording, readFixedListeningPilot, type FixedListeningContent } from "../src/content/fixed-listening.ts";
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
