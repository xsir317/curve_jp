import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { applyApprovedKana, applyRevisions } from "../tools/apply-n4-audio-revisions.mjs";

const oldClip = Buffer.concat([Buffer.from([255, 251]), Buffer.alloc(240, 1)]);
const newClip = Buffer.concat([Buffer.from([255, 251]), Buffer.alloc(240, 2)]);
const digest = (clip: Buffer) => createHash("sha256").update(clip).digest("hex");
const models = { acoustic: "local", acousticRevision: "first", written: "cloud" };

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "n4-audio-revisions-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const current = join(dir, "current"), candidate = join(dir, "candidate");
  mkdirSync(join(current, "audio"), { recursive: true });
  mkdirSync(join(candidate, "audio"), { recursive: true });
  const original = {
    id: "n4.sentence.5441efde47cd5101f3f6", number: "0062", references: [{ id: "n4.v030.vocabulary-example.1", number: "0062" }],
    source: "祖母は百歳まで生きました。", reading: "そぼはひゃくさいまでいきました。", expected: "そぼわひゃくさいまでいきました。",
    zh: "祖母活到一百岁。", audio: "audio/0062.mp3", sha256: digest(oldClip), playable: true, seconds: 2.5,
    synthesisText: "そぼはひゃくさいまで生きました。", spokenTranscript: "そぼわひゃくさいまでうきました",
    writtenTranscript: "祖母は100歳まで浮きました。", omniTranscript: null, spokenStatus: "differs", writtenStatus: "differs",
    omniStatus: "pending", queue: "priority", reasons: ["实音听写与参考有差异"],
  };
  const other = { ...original, id: "n4.sentence.other", number: "0063", audio: "audio/0063.mp3", sha256: "3".repeat(64) };
  const fresh = { ...original, sha256: digest(newClip), synthesisText: "祖母はひゃくさいまでいきました。",
    writtenTranscript: "祖母は100歳まで生きました。", spokenTranscript: "そぼわひゃくさいまでいきました", spokenStatus: "matches",
    omniTranscript: null as string | null };
  const originalReview = { batch: "n4-audio", model: "tts", voice: "voice", models, rows: [original, other] };
  const freshReview = { batch: "r1", model: "tts", voice: "voice", models, rows: [fresh] };
  const write = (root: string, file: string, value: unknown) => writeFileSync(join(root, file), JSON.stringify(value));
  write(current, "review.json", originalReview);
  writeFileSync(join(current, "index.html"), "old html");
  write(candidate, "review.json", freshReview);
  write(candidate, "plan.json", { model: "tts", voice: "voice", entries: [{ ...fresh, number: 62, original: "0062", text: fresh.synthesisText,
    ids: fresh.references, riskFlags: ["numeric-or-time"] }] });
  writeFileSync(join(current, original.audio), oldClip);
  writeFileSync(join(candidate, fresh.audio), newClip);
  return { current, candidate, originalReview, original, other, fresh, freshReview,
    saveOriginal: () => write(current, "review.json", originalReview),
    saveNew: () => write(candidate, "review.json", freshReview) };
}

test("leaves the old URL and unrelated decisions intact while staging a verified revision for human listening", (t) => {
  const { current, candidate, originalReview, original, other, fresh } = fixture(t);
  const preview = applyRevisions(current, candidate, ["0062"], { dryRun: true });
  assert.deepEqual(readdirSync(current).sort(), ["audio", "index.html", "review.json"]);

  const applied = applyRevisions(current, candidate, ["0062"]);
  assert.equal(applied.directory, preview.directory);
  assert.ok(applied.directory);
  const report = JSON.parse(readFileSync(join(current, "review.json"), "utf8"));
  assert.equal(report.batch, originalReview.batch);
  assert.deepEqual(report.rows[1], other);
  assert.equal(report.rows[0].id, original.id);
  assert.equal(report.rows[0].number, original.number);
  assert.equal(report.rows[0].queue, "focus");
  assert.match(report.rows[0].audio, /^revision-[a-f0-9]+\/062\.mp3$/u);
  assert.equal(report.rows[0].sha256, fresh.sha256);
  assert.deepEqual(readFileSync(join(current, original.audio)), oldClip);
  assert.deepEqual(readFileSync(join(current, report.rows[0].audio)), newClip);
  assert.deepEqual(JSON.parse(readFileSync(join(current, applied.directory, "review-before.json"), "utf8")), originalReview);
  assert.match(readFileSync(join(current, "index.html"), "utf8"), new RegExp(`data-batch="n4-audio"[\\s\\S]+src="${report.rows[0].audio}"`));
  assert.deepEqual(applyRevisions(current, candidate, ["0062"]).applied, []);
});

test("requires whitelisted numbers, matching lesson text, intact digests, and verified speech", (t) => {
  const { current, candidate, fresh, saveNew } = fixture(t);
  assert.throws(() => applyRevisions(current, candidate, ["0062", "0063"]), /#0063/u);
  fresh.expected = "そぼわひゃくさいまでうきました。";
  saveNew();
  assert.throws(() => applyRevisions(current, candidate, ["0062"]), /#0062.*正文或读音/u);
  fresh.expected = "そぼわひゃくさいまでいきました。";
  fresh.sha256 = "3".repeat(64);
  saveNew();
  assert.throws(() => applyRevisions(current, candidate, ["0062"]), /#0062.*SHA-256/u);
  fresh.sha256 = digest(newClip);
  fresh.spokenTranscript = "そぼわひゃくさいまでうきました";
  saveNew();
  assert.throws(() => applyRevisions(current, candidate, ["0062"]), /#0062.*听写/u);
  assert.deepEqual(readdirSync(current).sort(), ["audio", "index.html", "review.json"]);
});

test("accepts an independently heard reading with particle spelling only after local acoustic agreement", (t) => {
  const { current, candidate, fresh, freshReview, saveNew } = fixture(t);
  freshReview.models = { ...models, omni: "blind-phonetic" } as typeof models;
  fresh.writtenTranscript = "祖母は100歳まで行きました。";
  fresh.omniTranscript = "そぼはひゃくさいまでいきました。";
  saveNew();
  assert.equal(applyRevisions(current, candidate, ["0062"], { dryRun: true }).applied.length, 1);
  fresh.omniTranscript = "そぼはひゃくさいまでうきました。";
  saveNew();
  assert.throws(() => applyRevisions(current, candidate, ["0062"], { dryRun: true }), /#0062.*听写/u);
});

test("retries alongside a partially written archive without overwriting it", (t) => {
  const { current, candidate } = fixture(t);
  const original = applyRevisions(current, candidate, ["0062"], { dryRun: true }).directory;
  if (!original) assert.fail("a new revision directory should be planned");
  mkdirSync(join(current, original));
  const applied = applyRevisions(current, candidate, ["0062"]);
  assert.notEqual(applied.directory, original);
  assert.deepEqual(readdirSync(join(current, original)), []);
});

test("reuses the approved kana recording while preserving the word and its old audio", (t) => {
  const { current, original, originalReview, other, saveOriginal } = fixture(t);
  const feedbackPath = join(current, "feedback.json");
  Object.assign(original, { id: "n4.word.5441efde47cd5101f3f6", source: "毛", reading: "け", expected: "け" });
  saveOriginal();

  const feedback = { batch: originalReview.batch, reviews: [{ id: original.id, number: original.number,
    sha256: original.sha256, status: "通过" }] };
  writeFileSync(feedbackPath, JSON.stringify(feedback));
  assert.throws(() => applyApprovedKana(current, ["0062"], { feedbackPath }), /已人工通过/u);
  feedback.reviews[0].status = "需修正";
  writeFileSync(feedbackPath, JSON.stringify(feedback));
  assert.throws(() => applyApprovedKana(current, ["0062", "0063"], { feedbackPath }), /#0063/u);
  const preview = applyApprovedKana(current, ["0062"], { feedbackPath, dryRun: true });
  assert.deepEqual(readdirSync(current).sort(), ["audio", "feedback.json", "index.html", "review.json"]);

  const applied = applyApprovedKana(current, ["0062"], { feedbackPath });
  assert.deepEqual(applied, preview);
  const report = JSON.parse(readFileSync(join(current, "review.json"), "utf8"));
  const [reused, unchanged] = report.rows;
  assert.deepEqual(unchanged, other);
  assert.equal(reused.id, original.id);
  assert.equal(reused.number, original.number);
  assert.equal(reused.source, "毛");
  assert.equal(reused.queue, "reused");
  assert.equal(reused.writtenTranscript, null);
  assert.equal(reused.spokenTranscript, null);
  assert.equal(reused.reusedFrom.kind, "kana");
  assert.equal(reused.reusedFrom.id, "k.け");
  assert.equal(reused.sha256, digest(readFileSync(reused.reusedFrom.path)));
  assert.deepEqual(readFileSync(join(current, reused.audio)), readFileSync(reused.reusedFrom.path));
  assert.deepEqual(readFileSync(join(current, original.audio)), oldClip);
  assert.deepEqual(applyApprovedKana(current, ["0062"], { feedbackPath }).applied, []);
});

test("only explicit whitelisted failures may enter the priority queue for fresh listening", (t) => {
  const { current, candidate, fresh, saveNew } = fixture(t);
  fresh.spokenTranscript = "そぼわひゃくさいまでうきました";
  saveNew();
  assert.throws(() => applyRevisions(current, candidate, ["0062"]), /#0062.*听写/u);
  assert.throws(() => applyRevisions(current, candidate, ["0062"], { needsListen: ["0063"] }), /子集/u);
  const result = applyRevisions(current, candidate, ["0062"], { needsListen: ["0062"] });
  assert.equal(result.applied.length, 1);
  const report = JSON.parse(readFileSync(join(current, "review.json"), "utf8"));
  assert.equal(report.rows[0].queue, "priority");
  assert.equal(report.rows[0].spokenStatus, "differs");
  assert.equal(report.rows[0].spokenTranscript, fresh.spokenTranscript);
  assert.equal(report.rows[0].writtenTranscript, fresh.writtenTranscript);
  assert.ok(report.rows[0].reasons.includes("重录候选，模型听写待确认"));
});

test("accepts a human rejection for only the current recording in the current batch", (t) => {
  const { current, candidate, original, originalReview, fresh, saveOriginal, saveNew } = fixture(t);
  Object.assign(original, { spokenStatus: "matches", writtenStatus: "matches",
    spokenTranscript: fresh.spokenTranscript, writtenTranscript: fresh.writtenTranscript });
  saveOriginal();
  fresh.spokenTranscript = "そぼわひゃくさいまでうきました";
  saveNew();
  const feedbackPath = join(current, "feedback.json");
  const decision = { id: original.id, number: original.number, sha256: original.sha256, status: "需修正", note: "音调不对" };
  const writeFeedback = (reviews: unknown[], batch = originalReview.batch) =>
    writeFileSync(feedbackPath, JSON.stringify({ batch, reviews }));
  const needsListen = ["0062"];

  assert.throws(() => applyRevisions(current, candidate, needsListen, { needsListen }), /#0062/u);
  for (const ignored of [
    { ...decision, status: "通过" },
    { ...decision, sha256: "4".repeat(64) },
    { ...decision, id: "n4.sentence.5441efde47cd5101f3f7" },
    { ...decision, number: "0063" },
  ]) {
    writeFeedback([ignored]);
    assert.throws(() => applyRevisions(current, candidate, needsListen, { needsListen, feedbackPath }), /#0062/u);
  }
  writeFeedback([decision], "another-batch");
  assert.throws(() => applyRevisions(current, candidate, needsListen, { needsListen, feedbackPath }), /反馈.*批次/u);
  writeFeedback([decision, { ...decision, status: "通过" }]);
  assert.throws(() => applyRevisions(current, candidate, needsListen, { needsListen, feedbackPath }), /反馈.*重复/u);
  writeFeedback([{ ...decision, sha256: [decision.sha256] }]);
  assert.throws(() => applyRevisions(current, candidate, needsListen, { needsListen, feedbackPath }), /反馈.*格式/u);

  writeFeedback([{ ...decision, sha256: "4".repeat(64), status: "通过" }, decision]);
  fresh.playable = false;
  saveNew();
  assert.throws(() => applyRevisions(current, candidate, needsListen, { needsListen, feedbackPath }), /候选缺少可播放音频或听写证据/u);
  fresh.playable = true;
  saveNew();
  const applied = applyRevisions(current, candidate, needsListen, { needsListen, feedbackPath });
  assert.equal(applied.applied.length, 1);
  const report = JSON.parse(readFileSync(join(current, "review.json"), "utf8"));
  assert.equal(report.rows[0].queue, "priority");
  assert.equal(report.rows[0].sha256, fresh.sha256);
});

test("a source revision keeps the number and references and archives the rejected content identity", (t) => {
  const { current, candidate, original, originalReview, fresh, saveOriginal, saveNew } = fixture(t);
  const idOf = (source: string, reading: string) =>
    `n4.sentence.${digest(Buffer.from(JSON.stringify(["sentence", source, reading]))).slice(0, 20)}`;
  original.id = idOf(original.source, original.reading);
  saveOriginal();
  Object.assign(fresh, { source: "祖母は百歳まで暮らしました。", reading: "そぼはひゃくさいまでくらしました。",
    expected: "そぼわひゃくさいまでくらしました。", synthesisText: "祖母は百歳まで暮らしました。",
    spokenTranscript: "そぼわひゃくさいまでくらしました", writtenTranscript: "祖母は百歳まで暮らしました。" });
  fresh.id = idOf(fresh.source, fresh.reading);
  saveNew();
  writeFileSync(join(candidate, "plan.json"), JSON.stringify({ model: "tts", voice: "voice", entries: [{
    ...fresh, number: 62, original: "0062", ids: fresh.references, text: fresh.synthesisText,
  }] }));
  const feedbackPath = join(current, "feedback.json");
  const rejected = { id: original.id, number: original.number, sha256: original.sha256, status: "需修正" };
  const saveDecision = (decision: typeof rejected) => writeFileSync(feedbackPath,
    JSON.stringify({ batch: originalReview.batch, reviews: [decision] }));
  saveDecision(rejected);
  assert.throws(() => applyRevisions(current, candidate, ["0062"], { feedbackPath }), /正文或读音/u);
  const options = { feedbackPath, sourceRevisions: ["0062"] };
  saveDecision({ ...rejected, sha256: "4".repeat(64) });
  assert.throws(() => applyRevisions(current, candidate, ["0062"], options), /同一指纹的人审修正意见/u);
  saveDecision(rejected);

  assert.equal(applyRevisions(current, candidate, ["0062"], options).applied.length, 1);
  const report = JSON.parse(readFileSync(join(current, "review.json"), "utf8"));
  assert.equal(report.rows[0].id, fresh.id);
  assert.equal(report.rows[0].number, original.number);
  assert.deepEqual(report.rows[0].references, original.references);
  assert.deepEqual(report.rows[0].previousAssets,
    [{ source: original.source, reading: original.reading, sha256: original.sha256 }]);
  assert.deepEqual(readFileSync(join(current, original.audio)), oldClip);
});

test("an explicit Katakana revision can stage fresh listening when the previous take passed screening", (t) => {
  const { current, candidate, original, fresh, saveOriginal, saveNew } = fixture(t);
  const source = "窓にカーテンをかけます。";
  const reading = "まどにかーてんをかけます。";
  const expected = "まどにかーてんおかけます。";
  Object.assign(original, { source, reading, expected, synthesisText: "窓にかーてんをかけます。", queue: "regular",
    spokenStatus: "matches", writtenStatus: "matches" });
  saveOriginal();
  Object.assign(fresh, { source, reading, expected, writtenTranscript: source, spokenTranscript: "まどにかてんおかけます" });
  const saveWithInput = (text: string) => {
    fresh.synthesisText = text;
    saveNew();
    writeFileSync(join(candidate, "plan.json"), JSON.stringify({ model: "tts", voice: "voice", entries: [{
      ...fresh, number: 62, original: "0062", ids: fresh.references, text,
    }] }));
  };
  const numbers = ["0062"];
  saveWithInput(source);
  assert.throws(() => applyRevisions(current, candidate, numbers, { needsListen: numbers }), /同一指纹/u);
  const options = { katakanaRevisions: numbers, needsListen: numbers };
  saveWithInput("窓にかーてんをかけます。");
  assert.throws(() => applyRevisions(current, candidate, numbers, options), /片假名/u);
  saveWithInput(source);
  assert.equal(applyRevisions(current, candidate, numbers, options).applied.length, 1);
  const published = JSON.parse(readFileSync(join(current, "review.json"), "utf8")).rows[0];
  assert.equal(published.queue, "priority");
  assert.equal(published.synthesisText, source);
  assert.equal(published.expected, expected);
  assert.deepEqual(applyRevisions(current, candidate, numbers, options).applied, []);
});
