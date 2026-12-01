import assert from "node:assert/strict";
import { test } from "node:test";
import { acousticTranscripts, audioPlans, checkTranscript, phoneticRequest, recognitionRequest, runAudioJobs, synthesisRequest } from "../tools/build-sentence-audio-review.mjs";

const date = { id: "s.n5.qd.012", text: "四月一日に行きます。", reading: "しがつついたちにいきます。", zh: "四月一日去。" };

test("batch dispatch bounds simultaneous audio jobs and visits each once", async () => {
  let active = 0;
  let peak = 0;
  const visited: number[] = [];
  await runAudioJobs([0, 1, 2, 3, 4], 2, async (job: number) => {
    peak = Math.max(peak, ++active);
    await new Promise((done) => setTimeout(done, 1));
    visited.push(job);
    active--;
  });
  assert.equal(peak, 2);
  assert.deepEqual(visited.sort(), [0, 1, 2, 3, 4]);
});

test("potential particles without an explicit pronunciation stay in manual review", () => {
  const [plan] = audioPlans([{ ...date, text: "今日は休みです。", reading: "きょうはやすみです。" }]);
  assert.deepEqual(checkTranscript(plan, "きょうはやすみです", "phonetic"), { status: "unverifiable", priority: true });
});

test("phonetic comparison never promotes written digits or han to a pronunciation match", () => {
  const [plan] = audioPlans([date]);
  assert.equal(checkTranscript(plan, "しがつ１にちにいきます。", "phonetic").status, "unverifiable");
  assert.equal(checkTranscript(plan, "四月一日ニイキマス", "phonetic").status, "unverifiable");
  assert.equal(checkTranscript(plan, "シガツ・ツイタチニイキマス", "phonetic").status, "matches");
});

test("local acoustic readings are keyed by exact audio and reject conflicting results", () => {
  const sha256 = "a".repeat(64);
  const row = { sha256, transcript: "はつか" };
  const report = { model: "kana-ctc", revision: "test-1", rows: [row, row] };
  assert.equal(acousticTranscripts(report).transcripts.get(sha256), "はつか");
  assert.equal(acousticTranscripts(report).transcripts.has("b".repeat(64)), false);
  assert.throws(() => acousticTranscripts({ ...report, rows: [row, { ...row, transcript: "にじゅうにち" }] }));
});

test("sentence audio only sends a complete kana reading and reuses identical audio inputs", () => {
  assert.throws(() => audioPlans([{ ...date, reading: "4がつついたちにいきます。" }]), /s\.n5\.qd\.012/);
  assert.throws(() => audioPlans([{ ...date, reading: "しがつ一日にいきます。" }]), /s\.n5\.qd\.012/);
  assert.throws(() => audioPlans([{ ...date, id: "../clip" }]));
  assert.throws(() => audioPlans([date, date]), /s\.n5\.qd\.012/);
  const [first, second] = audioPlans([date, { ...date, id: "s.n5.qd.113", text: "4月1日に行きます。" }]);
  assert.equal(first.audio, second.audio);
  assert.notEqual(first.audio, audioPlans([{ ...date, reading: "しがついちにちにいきます。" }])[0].audio);
  assert.equal(synthesisRequest(first.reading).input.text, date.reading);
  assert.equal(synthesisRequest(first.reading).input.language_hints[0], "ja");
});

test("phonetic screening independently checks the written and spoken forms of particles", () => {
  const [plan] = audioPlans([{ ...date, text: "卵はいくつですか？", reading: "たまごはいくつですか？", spoken: "たまごわいくつですか？" }]);
  assert.equal(checkTranscript(plan, "たまごはいくつですか").status, "unverifiable");
  assert.equal(checkTranscript(plan, "たまごわいくつですか").status, "matches");
  assert.equal(checkTranscript(plan, "たまごぺいくつですか").status, "differs");
  const request = phoneticRequest(Buffer.from("clip"));
  assert.equal(request.messages[0].content[0].input_audio?.data, "data:audio/mpeg;base64,Y2xpcA==");
  assert.doesNotMatch(JSON.stringify(request), /たまご|いくつ|卵/u);
  assert.equal(synthesisRequest(plan.reading).input.text, "たまごはいくつですか？");
});

test("ASR receives no reference text, compares recognized content, and keeps date readings in manual focus", () => {
  const [plan] = audioPlans([date]);
  const request = recognitionRequest(Buffer.from("clip"));
  assert.deepEqual(request.input.messages[0].content, [{ type: "input_audio", input_audio: { data: "data:audio/mpeg;base64,Y2xpcA==" } }]);
  assert.equal(checkTranscript(plan, "４月１日に行きます").status, "unverifiable");
  assert.equal(checkTranscript(plan, "シガツツイタチニイキマス").status, "matches");
  assert.equal(checkTranscript(plan, "しがついちにちにいきます").status, "differs");
  assert.equal(checkTranscript(plan, "四月二日に行きます。").status, "differs");
  assert.equal(checkTranscript(plan, "しがつついたちに行きます。", "phonetic").status, "unverifiable");
  assert.equal(checkTranscript(plan, "。").status, "empty");
  assert.equal(checkTranscript(plan, null).status, "unavailable");
  assert.deepEqual(checkTranscript(plan, "四月一日に行きます"), { status: "unverifiable", priority: true });
});
