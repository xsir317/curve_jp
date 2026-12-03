import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { evaluateN4AudioFeedback } from "../tools/import-n4-audio-feedback.ts";

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "curve-n4-audio-feedback-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const queue = ["regular", "focus", "priority", "reused", "pending"];
  const rows = queue.map((group, index) => {
    const number = String(index + 1).padStart(4, "0");
    const source = number;
    const reading = "あ".repeat(index + 1);
    const id = "n4.word." + createHash("sha256").update(JSON.stringify(["word", source, reading])).digest("hex").slice(0, 20);
    const bytes = Buffer.from(`录音 ${number}`);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const audio = `audio/${number}.mp3`;
    const path = `n5/audio/${sha256}.mp3`;
    mkdirSync(join(root, "audio"), { recursive: true });
    writeFileSync(join(root, audio), bytes);
    if (group === "reused") {
      mkdirSync(join(root, "n5/audio"), { recursive: true });
      writeFileSync(join(root, path), bytes);
    }
    return { id, number, source, reading, audio, sha256, playable: group !== "pending", queue: group,
      references: [{ id: `n4.v00${index}.word`, number }], spokenStatus: group === "priority" ? "differs" : "matches",
      spokenEvidence: group === "priority" ? null : "acoustic", writtenStatus: group === "reused" ? "pending" : "matches",
      omniStatus: "pending", writtenVariantConfirmed: false, writtenTranscript: source, reasons: group === "focus" ? ["历史易错词"] : [],
      ...(group === "reused" && { reusedFrom: { id: "w.n5.full.reused", number: "654", sha256, path } }) };
  });
  const manifest = { batch: "n4-audio", model: "cosyvoice-v2", voice: "loongtomoka_v2", rows,
    models: { acoustic: "kaiwa-kana-ctc", acousticRevision: "fixed", written: "qwen-asr", omni: "qwen-omni" } };
  const review = (index: number, status = "通过", sha256 = rows[index].sha256) => {
    const { id, number } = rows[index];
    return { id, number, sha256, status, note: "" };
  };
  const feedback = (...reviews: ReturnType<typeof review>[]) => ({ batch: manifest.batch, reviews });
  const evaluate = (...reviews: ReturnType<typeof review>[]) => evaluateN4AudioFeedback({
    root, reuseRoot: root, manifest, feedback: feedback(...reviews),
  });
  return { root, rows, manifest, review, feedback, evaluate };
}

test("区分机器筛查、复用、逐段人工通过和未完成筛查", (t) => {
  const { review, evaluate } = fixture(t);
  const result = evaluate(review(1), review(2, "待确认"), review(4));
  assert.deepEqual(result.rows.map(({ status, approval }) => [status, approval?.method]), [
    ["approved", "dual-model"], ["approved", "individual"], ["pending", undefined],
    ["approved", "reused-n5"], ["pending", undefined],
  ]);
  assert.equal(result.summary.machineApproved, 1);
  assert.equal(result.summary.individualApproved, 1);
  assert.equal(result.summary.reusedApproved, 1);
  assert.equal(evaluate().rows[1].status, "pending");
  assert.equal(evaluate(review(0, "需修正")).rows[0].status, "needs-revision");
  assert.equal(evaluate(review(0, "待确认")).rows[0].status, "pending");
});

test("重生成后历史通过失效，人工退回的普通项须重听", (t) => {
  const { review, evaluate } = fixture(t);
  const older = "0".repeat(64);
  const result = evaluate(review(1, "通过", older), review(0, "需修正", older));
  assert.deepEqual(result.obsolete.map(({ reason }) => reason), ["replaced", "replaced"]);
  assert.equal(result.rows[1].status, "pending");
  assert.equal(result.rows[0].status, "pending");
  assert.equal(evaluate(review(0, "需修正", older), review(0)).rows[0].approval?.method, "individual");
});

test("批次、稳定编号、素材 ID、重复反馈和已知指纹不得串用", (t) => {
  const data = fixture(t);
  const first = data.review(0);
  const second = data.review(1);
  assert.throws(() => data.evaluate({ ...first, number: second.number }), /编号或素材 ID 不符/);
  assert.throws(() => data.evaluate({ ...first, number: "1" }), /number/);
  assert.throws(() => data.evaluate({ ...first, sha256: second.sha256 }), /指纹属于其他素材/);
  assert.throws(() => data.evaluate(first, first), /反馈重复/);
  assert.throws(() => evaluateN4AudioFeedback({ root: data.root, reuseRoot: data.root, manifest: data.manifest,
    feedback: { batch: "another", reviews: [first] } }), /批次不符/);
  data.rows[0].references[0].number = "0002";
  assert.throws(() => data.evaluate(), /引用编号或素材 ID 不符/);
});

test("常规项须有双模型证据，原音频和 N5 复用源文件须可核验", (t) => {
  const data = fixture(t);
  const [regular, , , reused] = data.rows;
  regular.writtenStatus = "differs";
  assert.throws(() => data.evaluate(), /双模型证据/);
  regular.writtenStatus = "matches";
  rmSync(join(data.root, reused.reusedFrom!.path));
  assert.equal(data.evaluate().rows[3].status, "missing");
  rmSync(join(data.root, regular.audio));
  assert.equal(data.evaluate(data.review(0)).rows[0].status, "missing");
  writeFileSync(join(data.root, regular.audio), "文件已被覆盖");
  assert.throws(() => data.evaluate(), /SHA-256/);
  regular.audio = "../outside.mp3";
  assert.throws(() => data.evaluate(), /录音路径无效/);
});

test("两种直接假名听写一致时保留正写差异，不把它算作人工通过", (t) => {
  const data = fixture(t);
  const [regular] = data.rows;
  regular.writtenStatus = "differs";
  regular.writtenTranscript = "別の書き方";
  regular.writtenVariantConfirmed = true;
  regular.omniStatus = "matches";
  const approved = data.evaluate().rows[0];
  assert.deepEqual(approved.approval, {
    method: "dual-model", models: ["kaiwa-kana-ctc", "qwen-omni"], evidence: "spoken-and-spoken",
  });
  assert.equal(approved.screening.writtenTranscript, "別の書き方");
  assert.equal(approved.screening.writtenStatus, "differs");
  regular.omniStatus = "pending";
  assert.throws(() => data.evaluate(), /双模型证据/);
});

test("命令行读取网页导出和 BOM，返回只读 JSON 汇总", (t) => {
  const data = fixture(t);
  const reviewPath = join(data.root, "review.json");
  const feedbackPath = join(data.root, "feedback.json");
  const feedback = "\uFEFF" + JSON.stringify(data.feedback(data.review(1)));
  writeFileSync(reviewPath, JSON.stringify(data.manifest));
  writeFileSync(feedbackPath, feedback);
  const tool = fileURLToPath(new URL("../tools/import-n4-audio-feedback.ts", import.meta.url));
  const args = process.execArgv.filter((arg) => arg === "--experimental-strip-types");
  const run = spawnSync(process.execPath, [...args, tool, reviewPath, feedbackPath], { cwd: data.root, encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout), data.evaluate(data.review(1)));
  assert.equal(readFileSync(feedbackPath, "utf8"), feedback);
});
