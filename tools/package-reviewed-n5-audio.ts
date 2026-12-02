import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { z } from "zod";
import { evaluateAudioReviewFeedback } from "../src/content/audio-review-feedback.ts";
import { writeN5AudioPackage } from "../src/content/n5-audio-package.ts";
import { readApprovedN5TextRows } from "./build-n5-content-review.mjs";

const read = (file: string): unknown => JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/u, ""));
const reviewDirectory = ".local/n5-full-audio/cosy-v2-full/";

try {
  const { values } = parseArgs({ options: {
    output: { type: "string" },
    review: { type: "string", default: reviewDirectory + "review.json" },
    feedback: { type: "string", default: ".local/n5-cosy-v2-review-feedback.json" },
    selection: { type: "string", default: reviewDirectory + "selected-voices.json" },
    "batch-approval": { type: "string" },
    "source-plan": { type: "string", default: ".local/n5-full-audio-r1.json" },
  } });
  if (!values.output?.trim()) throw new Error("请用 --output 指定尚未创建的内容包目录。");
  if (existsSync(values.output)) throw new Error(`内容包目标已存在 ${values.output}`);
  const audioRoot = dirname(resolve(values.review));
  const report = evaluateAudioReviewFeedback({ root: audioRoot,
    manifest: read(values.review), feedback: read(values.feedback), selection: read(values.selection),
    batchApproval: values["batch-approval"] ? read(values["batch-approval"]) : undefined });
  if (report.rows.some((row) => row.status === "missing" && row.recordings.some(({ status }) => status === "通过"))) {
    throw new Error("已通过的录音缺失，无法生成完整内容包。");
  }
  const notes = new Map(report.rows.flatMap(({ recordings }) => recordings.map(({ sha256, note }) => [sha256, note])));
  const plan = z.array(z.object({ id: z.string(), text: z.string(), reading: z.string() })).parse(read(values["source-plan"]));
  // A shared recording displays one representative spelling in the review page.
  const shared = new Set(report.rows.flatMap(({ assets }) => assets.length > 1 ? assets.map(({ id }) => id) : []));
  const recordings = report.reusable.map((entry) => {
    const original = plan[Number(entry.number) - 1];
    if (original?.id !== entry.id || original.reading !== entry.reading ||
      original.text !== entry.source && !shared.has(entry.id)) throw new Error(`原始配音计划与试听编号不匹配 ${entry.number}`);
    return { ...entry, source: original.text, note: notes.get(entry.sha256) ?? "" };
  });
  const manifest = writeN5AudioPackage({ directory: values.output, audioRoot, recordings,
    rows: readApprovedN5TextRows({ includeAudio: true }) });
  console.log(JSON.stringify({ ...manifest, review: report.summary }, null, 2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
