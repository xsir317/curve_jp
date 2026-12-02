import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { evaluateAudioReviewFeedback } from "../src/content/audio-review-feedback.ts";

function readJson(file: string): unknown {
  return JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/u, ""));
}

const args = process.argv.slice(2);
if (args.length < 2 || args.length > 4) {
  console.error("用法：node tools/import-n5-audio-feedback.ts <试听清单.json> <反馈导出.json> [选定候选.json] [抽检放行.json]");
  process.exitCode = 2;
} else {
  const [manifestPath, feedbackPath, selectionPath, batchApprovalPath] = args;
  try {
    const result = evaluateAudioReviewFeedback({
      root: dirname(resolve(manifestPath)),
      manifest: readJson(manifestPath),
      feedback: readJson(feedbackPath),
      selection: selectionPath ? readJson(selectionPath) : undefined,
      batchApproval: batchApprovalPath ? readJson(batchApprovalPath) : undefined,
    });
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
