import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { buildReviewRows, recognize, reviewPage, screenRecording } from "../tools/build-n4-audio-review.mjs";

const entry = {
  id: "n4-sample", number: 21, original: "0021", source: "母は学校へ行きます。",
  reading: "はははがっこうへいきます。", expected: "ははわがっこうえいきます。", zh: "<妈妈去学校。>",
  text: "母は学校へ行きます。", riskFlags: [], ids: [{ id: "n4-ref", number: "0021" }],
  audio: "audio/0021.mp3",
};
const sha256 = "1".repeat(64);
const clip = { sha256, audio: entry.audio };
const matches = { acoustic: { transcript: "ははわがっこうえいきます", seconds: 1.7 }, written: { transcript: entry.source } };

test("checks actual particles and lexical は separately even when the ASR writes correct kanji", () => {
  const correct = screenRecording(entry, clip, matches);
  assert.equal(correct.spokenStatus, "matches");
  assert.equal(correct.writtenStatus, "matches");
  assert.equal(correct.queue, "focus");

  const spelling = screenRecording(entry, clip, { ...matches, acoustic: { ...matches.acoustic, transcript: "はははがっこうへいきます" } });
  assert.equal(spelling.spokenStatus, "ambiguous-particle");
  assert.equal(spelling.queue, "priority");

  const lexical = screenRecording(entry, clip, { ...matches, acoustic: { ...matches.acoustic, transcript: "わはわがっこうえいきます" } });
  assert.equal(lexical.spokenStatus, "differs");
  assert.equal(lexical.writtenStatus, "matches");
  assert.equal(lexical.queue, "priority");
});

test("does not use written Japanese to infer speech and accepts only reviewed particle を equivalence", () => {
  const word = { ...entry, source: "本を買います。", reading: "ほんをかいます。", expected: "ほんおかいます。" };
  const literal = screenRecording(word, clip, { acoustic: { transcript: word.reading, seconds: 1.3 }, written: { transcript: word.source } });
  assert.equal(literal.queue, "regular");
  const kanji = screenRecording(word, clip, { acoustic: { transcript: word.source, seconds: 1.3 }, written: { transcript: word.source } });
  assert.equal(kanji.queue, "priority");
  assert.equal(kanji.spokenStatus, "unverifiable");
  const uncertain = screenRecording({ ...word, expected: null }, clip, { acoustic: { transcript: literal.spokenTranscript ?? "", seconds: 1.3 }, written: { transcript: word.source } });
  assert.equal(uncertain.queue, "priority");
});

test("a known alternate reading is cleared by exact blind sound and written agreement", () => {
  for (const [source, reading, expected] of [
    ["席が空いています。", "せきがあいています。", "せきがあいています。"],
    ["アジアの国へ行きます。", "あじあのくにへいきます。", "あじあのくにえいきます。"],
    ["明日", "あす", "あす"],
  ]) {
    const example = { ...entry, source, reading, expected, riskFlags: ["known-multi-reading", ...(reading === expected ? [] : ["particle"])] };
    const evidence = { acoustic: { transcript: expected, seconds: 1.3 }, written: { transcript: source } };
    const confirmed = screenRecording(example, clip, evidence);
    assert.equal(confirmed.queue, "regular", source);
    assert.equal(confirmed.spokenEvidence, "acoustic");
    assert.deepEqual(confirmed.reasons, []);
    assert.equal(screenRecording(example, clip, { ...evidence, written: { transcript: "別の文。" } }).queue, "focus");
    assert.equal(screenRecording({ ...example, riskFlags: [...example.riskFlags, "numeric-or-time"] }, clip, evidence).queue, "focus");
    const conflicting = screenRecording(example, clip, { ...evidence, omni: { transcript: "ちがう" } });
    assert.equal(conflicting.queue, "priority");
  }
  const example = { ...entry, source: "アジアの国へ行きます。", reading: "あじあのくにへいきます。",
    expected: "あじあのくにえいきます。", riskFlags: ["known-multi-reading", "particle"] };
  const unresolved = screenRecording(example, clip, { acoustic: { transcript: example.reading, seconds: 1.3 }, written: { transcript: example.source } });
  assert.equal(unresolved.spokenStatus, "ambiguous-particle");
  assert.equal(unresolved.queue, "priority");

  const answer = { ...entry, source: "上手です。", reading: "じょうずです。", expected: "じょうずです。", riskFlags: ["known-multi-reading"] };
  const equivalent = screenRecording(answer, clip, { acoustic: { transcript: "じょーずです", seconds: 1.3 }, written: { transcript: answer.source } });
  assert.equal(equivalent.spokenStatus, "matches");
  assert.equal(equivalent.queue, "focus");
});

test("blind Omni may corroborate low-risk clips while preserving CTC disagreements and protected positions", () => {
  const ordinary = { ...entry, source: "白い雲。", reading: "しろいくも。", expected: "しろいくも。" };
  const recognition = { acoustic: { transcript: "しらいくも", seconds: 1.3 }, written: { transcript: ordinary.source }, omni: { transcript: "しろいくも" } };
  const corroborated = screenRecording(ordinary, clip, recognition);
  assert.equal(corroborated.spokenTranscript, "しらいくも");
  assert.equal(corroborated.spokenStatus, "differs");
  assert.equal(corroborated.omniStatus, "matches");
  assert.equal(corroborated.spokenEvidence, "omni");
  assert.equal(corroborated.queue, "regular");
  assert.equal(screenRecording({ ...ordinary, riskFlags: ["known-multi-reading"] }, clip, recognition).queue, "priority");
  assert.equal(screenRecording(ordinary, clip, { ...recognition, written: { transcript: "それは雲です。" } }).queue, "priority");
  assert.equal(screenRecording(ordinary, clip, { ...recognition, omni: { transcript: ordinary.source } }).queue, "priority");
  const particle = screenRecording(entry, clip, { ...matches, acoustic: { ...matches.acoustic, transcript: entry.reading }, omni: { transcript: entry.expected } });
  assert.equal(particle.queue, "priority");
});

test("harmless written variants leave the human queue only after two independent exact sound checks", () => {
  const example = { ...entry, source: "先生にあいさつします。", reading: "せんせいにあいさつします。", expected: "せんせいにあいさつします。" };
  const available = { acoustic: { transcript: "せんせいにあいさつします", seconds: 1.8 }, written: { transcript: "先生に挨拶します。" } };
  assert.equal(screenRecording(example, clip, available).queue, "focus");
  const confirmed = screenRecording(example, clip, { ...available, omni: { transcript: "せんせいにあいさつします" } });
  assert.equal(confirmed.queue, "regular");
  assert.equal(confirmed.writtenStatus, "differs");
  assert.equal(confirmed.writtenTranscript, "先生に挨拶します。");
  assert.equal(confirmed.writtenVariantConfirmed, true);
  assert.equal(screenRecording({ ...example, riskFlags: ["numeric-or-time"] }, clip, { ...available, omni: { transcript: example.expected } }).queue, "focus");
  assert.notEqual(screenRecording(example, clip, { ...available, omni: { transcript: example.source } }).queue, "regular");

  const unsupported = { ...available, acoustic: { ...available.acoustic, transcript: "せんせいにあいさしします" }, omni: { transcript: example.expected } };
  assert.equal(screenRecording(example, clip, unsupported).queue, "priority");
});

test("references repaired by static review still require listening to the existing audio", () => {
  const checked = { ...entry, riskFlags: ["reviewed-pronunciation-reference"] };
  const row = screenRecording(checked, clip, { ...matches, omni: { transcript: checked.expected } });
  assert.equal(row.spokenStatus, "matches");
  assert.equal(row.queue, "priority");
  assert.ok(row.reasons.includes("实音参照已逐句校对，录音待确认"));
});

test("keeps missing/decode/service failures separate from reviewer decisions and checks reused fingerprints", () => {
  assert.equal(screenRecording(entry, null, matches).queue, "pending");
  assert.equal(screenRecording(entry, clip, {}).queue, "pending");
  assert.equal(screenRecording(entry, clip, { ...matches, acoustic: { transcript: "", error: "DecodeError" } }).queue, "pending");
  const writtenFailed = screenRecording(entry, clip, { ...matches, written: { error: "DashScope HTTP 400" } });
  assert.equal(writtenFailed.queue, "priority");
  assert.equal(writtenFailed.writtenError, "DashScope HTTP 400");
  const omniFailed = screenRecording(entry, clip, { ...matches, omni: { error: "DashScope HTTP 400" } });
  assert.equal(omniFailed.queue, "priority");
  assert.equal(omniFailed.omniError, "DashScope HTTP 400");
  const reusable = { ...entry, reusedFrom: { id: "n5-reference", number: "123", sha256 } };
  assert.equal(screenRecording(reusable, clip, { acoustic: matches.acoustic }).queue, "reused");
  assert.throws(() => screenRecording(reusable, { ...clip, sha256: "2".repeat(64) }, matches), /SHA-256/u);
});

test("a clip-specific recognition error neither ends the batch nor retries until a new invocation", async (context) => {
  const directory = mkdtempSync(join(tmpdir(), "n4-audio-recognition-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const failed = join(directory, "failed.mp3"), usable = join(directory, "usable.mp3");
  writeFileSync(failed, "bad");
  writeFileSync(usable, "good");
  const badSha = "3".repeat(64), goodSha = "4".repeat(64);
  const unique = new Map([[badSha, failed], [goodSha, usable]]);
  const calls: string[] = [];
  const recognizer = { model: "fixture", cachePrefix: "fixture", async transcribe(_call: unknown, clip: Buffer) {
    calls.push(clip.toString());
    if (clip.toString() === "bad") throw Error("DashScope HTTP 400/InvalidParameter");
    return "はは";
  } };
  const options = { run: true, jobs: 1, failures: new Map(), createCall: () => async () => ({}) };
  const first = await recognize(unique, directory, recognizer, options);
  assert.equal(first.fatal, undefined);
  assert.equal(first.results.get(badSha)?.error, "DashScope HTTP 400/InvalidParameter");
  assert.equal(first.results.get(goodSha)?.transcript, "はは");
  await recognize(unique, directory, recognizer, options);
  assert.deepEqual(calls, ["bad", "good"]);
  await recognize(unique, directory, recognizer, { ...options, failures: new Map() });
  assert.deepEqual(calls, ["bad", "good", "bad"]);
  const unavailable = { ...recognizer, async transcribe() { throw Error("DashScope HTTP 403/InvalidApiKey"); } };
  assert.match((await recognize(unique, directory, unavailable, { ...options, failures: new Map() })).fatal ?? "", /InvalidApiKey/u);
});

test("pins numbers and audio fingerprints, puts only doubts in the default queue and exports per-clip decisions", () => {
  const ordinary = { ...entry, id: "n4-second", number: 7, original: "0007", source: "白い雲。", reading: "しろいくも。", expected: "しろいくも。", audio: "audio/0007.mp3" };
  const secondSha = "2".repeat(64);
  const rows = buildReviewRows([entry, ordinary], new Map([[entry.id, clip], [ordinary.id, { sha256: secondSha, audio: ordinary.audio }]]),
    new Map([[sha256, matches.acoustic], [secondSha, { transcript: "しろいくも", seconds: 1.2 }]]),
    new Map([[sha256, matches.written], [secondSha, { transcript: ordinary.source }]]));
  assert.deepEqual(rows.map((row) => [row.number, row.id, row.queue]), [["0021", entry.id, "focus"], ["0007", ordinary.id, "regular"]]);
  const page = reviewPage("n4-fixture", rows, { acoustic: "kaiwa-kana-ctc", written: "qwen-audio-3.1-asr-flash" });
  assert.match(page, /data-number="0021"/u);
  assert.match(page, /data-queue="regular"[^>]* hidden/u);
  assert.match(page, new RegExp(sha256, "u"));
  assert.ok(page.includes("&lt;妈妈去学校。&gt;"));
  assert.match(page, /导出复核结论/u);
  assert.match(page, /朗读实音/u);
  assert.match(page, /模型文字听写/u);
});
