import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { evaluateAudioReviewFeedback } from "../src/content/audio-review-feedback.ts";
import { verifyN5AudioPackage, writeN5AudioPackage } from "../src/content/n5-audio-package.ts";

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "curve-audio-results-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const audioBytes = readFileSync(new URL("../content/audio/kana/cosyvoice-u3042.mp3", import.meta.url));
  const recording = (name: string) => {
    const bytes = Buffer.concat([audioBytes, Buffer.from(name)]);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const audio = `${name}.mp3`;
    writeFileSync(join(root, audio), bytes);
    return { sha256, audio };
  };
  const original = recording("original");
  const pending = recording("unreviewed");
  const variant = { ...recording("candidate"), voice: "loongtomoka_v3" };
  const other = { ...recording("candidate-other"), voice: "loongyuuna_v2" };
  const archived = { ...recording("archived"), voice: "loongyuuna_v2" };
  const manifest = { voice: "loongtomoka_v2", rows: [
    { ...original, takes: [
      { original: "016", ids: [{ id: "s.first", number: "016" }], source: "あ。", reading: "あ。" },
      { original: "837", ids: [{ id: "s.alias", number: "837" }], source: "あ。", reading: "あ。" },
    ], variants: [variant, other], archived: [archived] },
    { ...pending, takes: [{ original: "044", ids: [{ id: "s.other", number: "044" }], source: "い。", reading: "い。" }] },
  ] };
  return { root, manifest, original, pending, variant, other, archived };
}

test("复用按音频实存字节确认的当前候选，同一录音的各编号和素材 ID 都保留", (t) => {
  const data = fixture(t);
  const feedback = [
    { sha256: data.original.sha256, number: ["016", "837"], status: "需修正", note: "重配" },
    { sha256: data.variant.sha256, originalSha: data.original.sha256, voice: data.variant.voice, number: ["837"], status: "通过" },
    { sha256: data.archived.sha256, originalSha: data.original.sha256, voice: data.archived.voice, number: ["016"], status: "通过" },
    { sha256: "a".repeat(64), number: ["044"], status: "通过" },
  ];
  const input = { root: data.root, manifest: data.manifest, feedback };
  const report = evaluateAudioReviewFeedback(input);
  assert.deepEqual(report.rows.map(({ status }) => status), ["approved", "pending"]);
  assert.deepEqual(report.obsolete.map(({ reason }) => reason), ["archived", "replaced"]);
  assert.deepEqual(report.reusable.map(({ id, number, relativePath, voice }) => [id, number, relativePath, voice]), [
    ["s.first", "016", data.variant.audio, data.variant.voice], ["s.alias", "837", data.variant.audio, data.variant.voice],
  ]);
  assert.deepEqual(evaluateAudioReviewFeedback(input), report);
});

test("已知指纹必须匹配每个反馈编号，以及候选的原始指纹与音色", (t) => {
  const data = fixture(t);
  const candidate = { sha256: data.variant.sha256, originalSha: data.original.sha256,
    voice: data.variant.voice, number: ["016"], status: "通过" };
  const evaluate = (feedback: unknown) => evaluateAudioReviewFeedback({ root: data.root, manifest: data.manifest, feedback });
  assert.throws(() => evaluate([{ ...candidate, number: ["016", "044"] }]), /编号不匹配/);
  assert.throws(() => evaluate([{ ...candidate, originalSha: data.pending.sha256 }]), /原始指纹或音色不匹配/);
  assert.throws(() => evaluate([{ ...candidate, voice: data.other.voice }]), /原始指纹或音色不匹配/);
  assert.throws(() => evaluate([candidate, { ...candidate, status: "需修正" }]), /重复反馈/);
});

test("多个通过候选需要明确选择，选择文件不能批准未通过的录音", (t) => {
  const data = fixture(t);
  const feedback = [data.variant, data.other].map(({ sha256, voice }) => ({
    sha256, voice, originalSha: data.original.sha256, number: ["016"], status: "通过",
  }));
  const input = { root: data.root, manifest: data.manifest, feedback };
  const selection = { [data.original.sha256]: { original: "016", voice: data.other.voice, sha256: data.other.sha256 } };
  assert.throws(() => evaluateAudioReviewFeedback(input), /多个候选通过/);
  assert.throws(() => evaluateAudioReviewFeedback({ ...input, feedback: feedback.slice(0, 1), selection }), /没有对应的当前通过反馈/);
  assert.equal(evaluateAudioReviewFeedback({ ...input, selection }).reusable[0].sha256, data.other.sha256);
});

function sampledFixture(t: TestContext) {
  const data = fixture(t);
  const manifest = { ...data.manifest, rows: data.manifest.rows.map((row) => ({
    ...row, variants: [], archived: [], queue: "常规抽听", spokenMatch: true, textMatch: true,
  })) };
  const feedback = [{ sha256: data.original.sha256, number: ["016"], status: "通过" }];
  const batchApproval = {
    approvedBy: "项目维护者", approvedOn: "2026-12-03", reason: "两种听写相符，人工抽检通过。",
    samples: [data.original.sha256], recordings: [data.pending.sha256],
  };
  return { ...data, manifest, feedback, batchApproval };
}

test("明确授权后，仅按当前指纹放行双模型一致的常规抽听录音，并区分审核方式", (t) => {
  const data = sampledFixture(t);
  const { root, manifest, feedback, batchApproval } = data;
  assert.equal(evaluateAudioReviewFeedback({ root, manifest, feedback }).rows[1].status, "pending");
  const report = evaluateAudioReviewFeedback({ root, manifest, feedback, batchApproval });
  assert.equal(report.summary.approved, 2);
  assert.equal(report.summary.individualApproved, 1);
  assert.equal(report.summary.sampledApproved, 1);
  assert.equal(report.rows[0].approval?.method, "individual");
  assert.equal(report.rows[1].approval?.method, "dual-transcription-sampled");
  assert.equal(report.rows[1].recordings[0].status, "");
  assert.equal(report.reusable.at(-1)?.approval.method, "dual-transcription-sampled");
  assert.match(report.rows[1].approval?.method === "dual-transcription-sampled" ? report.rows[1].approval.batch.sha256 : "", /^[0-9a-f]{64}$/u);
});

test("批次放行拒绝听写不一致、候选、历史退回、未审样本和陌生指纹", (t) => {
  const data = sampledFixture(t);
  const changedRow = (changes: object) => ({ ...data.manifest, rows: [data.manifest.rows[0], { ...data.manifest.rows[1], ...changes }] });
  assert.throws(() => evaluateAudioReviewFeedback({ ...data, manifest: changedRow({ spokenMatch: false }) }), /批次放行条件/);
  assert.throws(() => evaluateAudioReviewFeedback({ ...data, manifest: changedRow({ textMatch: false }) }), /批次放行条件/);
  assert.throws(() => evaluateAudioReviewFeedback({ ...data, manifest: changedRow({ queue: "优先人工听" }) }), /批次放行条件/);
  assert.throws(() => evaluateAudioReviewFeedback({ ...data, manifest: changedRow({ archived: [data.archived] }) }), /批次放行条件/);
  assert.throws(() => evaluateAudioReviewFeedback({ ...data, manifest: changedRow({ variants: [data.variant] }) }), /批次放行条件/);
  assert.throws(() => evaluateAudioReviewFeedback({ ...data, feedback: [] }), /抽检样本.*人工通过/);
  assert.throws(() => evaluateAudioReviewFeedback({ ...data, batchApproval: { ...data.batchApproval, recordings: ["a".repeat(64)] } }), /批次放行条件/);
  assert.throws(() => evaluateAudioReviewFeedback({ ...data, feedback: [...data.feedback,
    { sha256: "f".repeat(64), number: ["044"], status: "需修正" }] }), /批次放行条件/);
  assert.throws(() => evaluateAudioReviewFeedback({ ...data, feedback: [...data.feedback,
    { sha256: data.pending.sha256, number: ["044"], status: "待确认" }] }), /批次放行条件/);
});

test("命令行批次放行的授权来源随 MP3 写入并通过内容库校验", (t) => {
  const data = sampledFixture(t);
  const paths = ["review.json", "feedback.json", "selected.json", "batch-approval.json"].map((file) => join(data.root, file));
  const inputs = [data.manifest, data.feedback, {}, data.batchApproval];
  paths.forEach((file, index) => writeFileSync(file, JSON.stringify(inputs[index]), "utf8"));
  const cli = fileURLToPath(new URL("../tools/import-n5-audio-feedback.ts", import.meta.url));
  const run = spawnSync(process.execPath, [cli, ...paths], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  const expected = evaluateAudioReviewFeedback(data);
  assert.deepEqual(JSON.parse(run.stdout), expected);
  const directory = join(data.root, "package");
  const rows = expected.reusable.map(({ id, source, reading }) => ({
    kind: "sentence", id, source: "review.md", reviewVersion: "reviewed-text", note: "", content: { source, reading },
    audio: [{ id, text: source, reading }],
  }));
  const manifest = writeN5AudioPackage({ directory, audioRoot: data.root, rows,
    recordings: expected.reusable.map((entry) => ({ ...entry, note: "" })) });
  assert.deepEqual(verifyN5AudioPackage(directory), manifest);
  const database = new DatabaseSync(join(directory, manifest.database.file), { readOnly: true });
  try {
    const row = database.prepare("SELECT payload FROM reviewed_content_records WHERE kind = 'audio' AND id = ?").get("s.other");
    assert.deepEqual(JSON.parse(String(row?.payload)).review.approval, expected.rows[1].approval);
  } finally {
    database.close();
  }
});

test("缺失录音不会复用，字节不匹配和越界路径会报错", (t) => {
  const data = fixture(t);
  const input = { root: data.root, manifest: data.manifest,
    feedback: [{ sha256: data.pending.sha256, number: ["44"], status: "通过" }] };
  rmSync(join(data.root, data.pending.audio));
  const report = evaluateAudioReviewFeedback(input);
  assert.equal(report.rows[1].status, "missing");
  assert.deepEqual(report.reusable, []);
  writeFileSync(join(data.root, data.pending.audio), "tampered bytes");
  assert.throws(() => evaluateAudioReviewFeedback(input), /不符合 SHA-256/);
  data.manifest.rows[1].audio = "../outside.mp3";
  assert.throws(() => evaluateAudioReviewFeedback(input), /录音路径无效/);
});

test("清单中的符号链接无法指向试听目录以外", { skip: process.platform === "win32" }, (t) => {
  const data = fixture(t);
  const separate = fixture(t);
  rmSync(join(data.root, data.pending.audio));
  symlinkSync(join(separate.root, separate.pending.audio), join(data.root, data.pending.audio));
  assert.throws(() => evaluateAudioReviewFeedback({ root: data.root, manifest: data.manifest, feedback: [] }), /录音路径越界/);
});

test("命令行接受带 BOM 的用户导出并输出 JSON，所有输入保持原样", (t) => {
  const data = fixture(t);
  const paths = ["review.json", "feedback.json", "selected.json"].map((file) => join(data.root, file));
  const inputs = [JSON.stringify(data.manifest), "\uFEFF" + JSON.stringify([
    { sha256: data.original.sha256, number: ["016"], status: "通过" },
  ]), "{}"];
  paths.forEach((file, index) => writeFileSync(file, inputs[index], "utf8"));
  const files = readdirSync(data.root);
  const cli = fileURLToPath(new URL("../tools/import-n5-audio-feedback.ts", import.meta.url));
  const run = spawnSync(process.execPath, [cli, ...paths], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(JSON.parse(run.stdout).reusable.length, 2);
  assert.deepEqual(paths.map((file) => readFileSync(file, "utf8")), inputs);
  assert.deepEqual(readdirSync(data.root), files);
});
