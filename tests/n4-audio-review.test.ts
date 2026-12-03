import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { buildReviewRows, recognize, reviewPage, screenRecording } from "../tools/build-n4-audio-review.mjs";
import { phoneticRequest, recognitionRequest } from "../tools/build-sentence-audio-review.mjs";
import { findApprovedKanaRecording } from "../tools/n4-approved-kana.mjs";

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

test("offline rebuilds keep unapproved words of up to four kana in the doubts queue", (context) => {
  const root = mkdtempSync(join(tmpdir(), "n4-short-word-review-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const output = join(root, ".local", "rebuild");
  const feedbackPath = join(root, ".local", "feedback.json");
  const reportPath = join(output, "review.json"), pagePath = join(output, "index.html");
  mkdirSync(join(output, "audio"), { recursive: true });
  mkdirSync(join(output, "recognition-cache"));
  const writtenModel = recognitionRequest(Buffer.alloc(0)).model;
  const entries = [
    { source: "会釈", reading: "えしゃく", kind: "word" },
    { source: "テーブル", reading: "テーブル", kind: "word" },
    { source: "泊まる", reading: "とまる", kind: "word" },
    { source: "授業", reading: "じゅぎょう", kind: "word" },
    { source: "行く。", reading: "いく。", kind: "sentence" },
  ].map(({ source, reading, kind }, index) => {
    const number = index + 1, original = String(number).padStart(4, "0");
    const bytes = Buffer.concat([Buffer.from([255, 251]), Buffer.alloc(240, number)]);
    const sha256 = createHash("sha256").update(bytes).digest("hex"), audio = `audio/${original}.mp3`;
    writeFileSync(join(output, audio), bytes);
    writeFileSync(join(output, "recognition-cache", `${writtenModel}-${sha256}.json`),
      JSON.stringify({ model: writtenModel, sha256, transcript: source }));
    return { id: `n4.${kind}.${original}`, number, original, source, reading, expected: reading, audio, sha256,
      text: source, zh: "试用", ids: [{ id: "n4-ref", number: original }] };
  });
  writeFileSync(join(output, "plan.json"), JSON.stringify({ model: "tts", voice: "voice", entries }));
  writeFileSync(join(output, "kana-recognition.json"), JSON.stringify({ model: "shrippen/kaiwa-kana-ctc",
    revision: "99dd836ea672ee18abc88c7d6bb54fbbd187835b",
    rows: entries.map(({ sha256, reading }) => ({ sha256, transcript: reading, seconds: 1 })) }));
  const decision = ({ original: number, id, sha256 }: typeof entries[number]) => ({ number, id, sha256, status: "通过", note: "" });
  const reviews = [{ ...decision(entries[0]), sha256: "a".repeat(64) }, { ...decision(entries[1]), id: "n4.word.previous" },
    decision(entries[2])];
  writeFileSync(feedbackPath, JSON.stringify({ batch: "rebuild", reviews }));
  const script = fileURLToPath(new URL("../tools/build-n4-audio-review.mjs", import.meta.url));
  const rebuild = (...flags: string[]) => spawnSync(process.execPath,
    [script, join(output, "plan.json"), output, ...flags], { cwd: root, encoding: "utf8" });
  const first = rebuild(`--short-word-feedback=${feedbackPath}`);
  assert.equal(first.status, 0, first.stderr);
  const saved = JSON.parse(readFileSync(reportPath, "utf8"));
  assert.equal(saved.shortWordFeedback, ".local/feedback.json");
  assert.deepEqual(saved.rows.map(({ queue }: { queue: string }) => queue), ["focus", "focus", "regular", "regular", "regular"]);
  assert.match(readFileSync(pagePath, "utf8"), /疑问（2）/u);

  writeFileSync(feedbackPath, JSON.stringify({ batch: "rebuild", reviews: [...reviews, decision(entries[0])] }));
  const second = rebuild();
  assert.equal(second.status, 0, second.stderr);
  const refreshed = JSON.parse(readFileSync(reportPath, "utf8"));
  assert.equal(refreshed.shortWordFeedback, saved.shortWordFeedback);
  assert.deepEqual(refreshed.rows.map(({ queue }: { queue: string }) => queue), ["regular", "focus", "regular", "regular", "regular"]);
  assert.match(readFileSync(pagePath, "utf8"), /疑问（1）/u);

  const previousReport = readFileSync(reportPath, "utf8"), previousPage = readFileSync(pagePath, "utf8");
  writeFileSync(feedbackPath, JSON.stringify({ batch: "different-batch", reviews }));
  const invalid = rebuild();
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /批次/u);
  assert.equal(readFileSync(reportPath, "utf8"), previousReport);
  assert.equal(readFileSync(pagePath, "utf8"), previousPage);
});

test("a complete offline rebuild preserves applied revisions and rejects conflicts", (context) => {
  const root = mkdtempSync(join(tmpdir(), "n4-audio-review-rebuild-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const output = join(root, ".local", "rebuild");
  const revision = "revision-123456abcdef/021.mp3";
  mkdirSync(join(output, "revision-123456abcdef"), { recursive: true });
  const other = { ...entry, id: "n4-other", number: 22, original: "0022", audio: "audio/0022.mp3",
    ids: [{ id: "n4-other-ref", number: "0022" }] };
  writeFileSync(join(output, "plan.json"), JSON.stringify({ model: "tts", voice: "voice", entries: [entry, other] }));
  const script = fileURLToPath(new URL("../tools/build-n4-audio-review.mjs", import.meta.url));
  const rebuild = () => spawnSync(process.execPath, [script, join(output, "plan.json"), output], { cwd: root, encoding: "utf8" });
  assert.equal(rebuild().status, 0);
  const path = join(output, "review.json");
  const report = JSON.parse(readFileSync(path, "utf8"));
  const bytes = Buffer.concat([Buffer.from([255, 251]), Buffer.alloc(240, 2)]);
  writeFileSync(join(output, revision), bytes);
  const repaired = { ...screenRecording(entry, { audio: revision, sha256: createHash("sha256").update(bytes).digest("hex") }, matches),
    synthesisText: "母はがっこうへいきます。", omniTranscript: entry.reading, reasons: ["重录候选，待人工确认"] };
  const saved = { ...report, models: { ...report.models, omni: phoneticRequest(Buffer.alloc(0)).model }, rows: [repaired, report.rows[1]] };
  writeFileSync(path, JSON.stringify(saved));
  const refreshed = rebuild();
  assert.equal(refreshed.status, 0, refreshed.stderr);
  const replayed = JSON.parse(readFileSync(path, "utf8"));
  assert.deepEqual(replayed.rows, saved.rows);
  assert.deepEqual(replayed.models, saved.models);
  assert.equal(replayed.counts.focus, 1);
  assert.match(readFileSync(join(output, "index.html"), "utf8"), /src="revision-123456abcdef\/021\.mp3"/u);

  for (const [change, message] of [[{ source: "别的正文" }, /#0021.*正文或读音/u], [{ sha256 }, /#0021.*SHA-256/u]] as const) {
    const inconsistent = JSON.stringify({ ...saved, rows: [{ ...repaired, ...change }, saved.rows[1]] });
    writeFileSync(path, inconsistent);
    const failed = rebuild();
    assert.equal(failed.status, 1);
    assert.match(failed.stderr, message);
    assert.equal(readFileSync(path, "utf8"), inconsistent);
  }
});

test("an offline rebuild preserves an approved kana recording and shows its source without review buttons", (context) => {
  const root = mkdtempSync(join(tmpdir(), "n4-kana-audio-review-rebuild-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const output = join(root, ".local", "rebuild");
  const revision = "revision-123456abcdef/021.mp3";
  const word = { ...entry, id: "n4.word.fixture", source: "毛", reading: "け", expected: "け" };
  const audio = "audio/kana/cosyvoice-u3051.mp3", path = `content/${audio}`;
  const id = "k.け";
  mkdirSync(join(root, "content/audio/kana"), { recursive: true });
  mkdirSync(join(output, "revision-123456abcdef"), { recursive: true });
  writeFileSync(join(root, "content/kana.json"), JSON.stringify([{ id, type: "kana", form: "け", audio }]));
  writeFileSync(join(output, "plan.json"), JSON.stringify({ model: "tts", voice: "voice", entries: [word] }));
  const script = fileURLToPath(new URL("../tools/build-n4-audio-review.mjs", import.meta.url));
  const rebuild = () => spawnSync(process.execPath, [script, join(output, "plan.json"), output], { cwd: root, encoding: "utf8" });
  assert.equal(rebuild().status, 0);
  const reportPath = join(output, "review.json");
  const report = JSON.parse(readFileSync(reportPath, "utf8"));
  const bytes = Buffer.concat([Buffer.from([255, 251]), Buffer.alloc(240, 2)]);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  writeFileSync(join(root, path), bytes);
  writeFileSync(join(output, revision), bytes);
  const reused = { ...report.rows[0], audio: revision, sha256, queue: "reused", reasons: [], playable: true,
    synthesisText: null, seconds: null,
    reusedFrom: { kind: "kana", id, sha256, path } };
  writeFileSync(reportPath, JSON.stringify({ ...report, rows: [reused] }));
  const refreshed = rebuild();
  assert.equal(refreshed.status, 0, refreshed.stderr);
  const replayed = JSON.parse(readFileSync(reportPath, "utf8"));
  assert.deepEqual(replayed.rows, [reused]);
  assert.equal(replayed.counts.reused, 1);
  const page = readFileSync(join(output, "index.html"), "utf8");
  assert.match(page, /data-queue="reused" hidden/u);
  assert.match(page, /复用已审五十音录音.*k\.け/u);
  assert.doesNotMatch(page, /data-status="通过"/u);

  rmSync(join(root, path));
  const invalid = rebuild();
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /#0021.*五十音录音/u);
});

test("the lexical interjection あ keeps its intonation instead of inheriting the chart sound", () => {
  const repository = fileURLToPath(new URL("../", import.meta.url));
  const interjection = { id: "n4.word.interjection", source: "あ", reading: "あ", expected: "あ" };
  assert.ok(findApprovedKanaRecording(repository, { ...interjection, source: "亜" }));
  assert.equal(findApprovedKanaRecording(repository, interjection)?.reusedFrom.id, undefined);
});
