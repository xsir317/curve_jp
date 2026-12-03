import { createHash } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";

import { reviewPage, screenRecording } from "./build-n4-audio-review.mjs";
import { looksLikeMp3 } from "./build-sentence-audio-review.mjs";

const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const json = (value) => JSON.stringify(value, null, 2) + "\n";
const readJson = (path) => JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/u, ""));
const numberPattern = /^(?!0000)\d{4}$/u;
const shaPattern = /^[a-f0-9]{64}$/u;
const contentFields = ["id", "source", "reading", "expected"];

function inside(root, path) {
  const rel = relative(root, path);
  return rel && !isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`);
}

function readRecording(root, row) {
  const path = realpathSync(resolve(root, row.audio));
  if (!inside(root, path)) throw new Error(`#${row.number} 录音路径不在批次目录内。`);
  const bytes = readFileSync(path);
  if (!looksLikeMp3(bytes) || !shaPattern.test(row.sha256) || digest(bytes) !== row.sha256) {
    throw new Error(`#${row.number} 录音不是有效 MP3 或 SHA-256 不符。`);
  }
  return bytes;
}

function indexed(rows, keyOf) {
  const byNumber = new Map();
  for (const row of rows) {
    const key = keyOf(row);
    if (!numberPattern.test(key) || byNumber.has(key)) throw new Error(`试听编号无效或重复 ${key}。`);
    byNumber.set(key, row);
  }
  return byNumber;
}

function readFeedback(path, batch) {
  const decisions = new Map();
  if (!path) return decisions;
  const feedback = readJson(path);
  if (typeof batch !== "string" || feedback?.batch !== batch || !Array.isArray(feedback.reviews)) {
    throw new Error("反馈格式或试听批次不符。");
  }
  for (const decision of feedback.reviews) {
    if (typeof decision?.number !== "string" || !numberPattern.test(decision.number) ||
        typeof decision.sha256 !== "string" || !shaPattern.test(decision.sha256) ||
        typeof decision.id !== "string" || !["通过", "需修正", "待确认", ""].includes(decision.status)) {
      throw new Error("反馈条目格式无效。");
    }
    const key = `${decision.number}:${decision.sha256}`;
    if (decisions.has(key)) throw new Error(`#${decision.number} 反馈指纹重复。`);
    decisions.set(key, decision);
  }
  return decisions;
}

function japaneseNumber(decimal) {
  if (decimal === "0") return "〇";
  return [...decimal].map((digit, position) => {
    const place = decimal.length - position - 1;
    if (digit === "0") return "";
    const symbol = digit === "1" && place > 0 ? "" : "〇一二三四五六七八九"[Number(digit)];
    return symbol + ["", "十", "百", "千"][place];
  }).join("");
}

function normalizedWriting(text) {
  return text.normalize("NFKC").replace(/(?<![\d.,])[1-9]\d{0,3}(?![\d.,])|(?<![\d.,])0(?![\d.,])/gu, japaneseNumber)
    .replace(/[\p{P}\s]/gu, "").replace(/[ァ-ヶ]/gu, (char) => String.fromCharCode(char.charCodeAt(0) - 0x60));
}

function isReviewedParticleSpelling(transcript, row) {
  const heard = normalizedWriting(transcript);
  const writing = normalizedWriting(row.reading);
  const speech = normalizedWriting(row.expected);
  const particleSound = { は: "わ", へ: "え", を: "お" };
  return /^[ぁ-ゖー]+$/u.test(heard) && heard === writing && heard.length === speech.length &&
    [...heard].every((char, index) => char === speech[index] || particleSound[char] === speech[index]);
}

function verifyCandidate(before, fresh, plan, from, models, needsListen) {
  const number = before.number;
  if (!fresh || !plan) throw new Error(`#${number} 缺少重录试听或合成清单。`);
  if (plan.number !== Number(number) || fresh.audio !== `audio/${number}.mp3` || plan.audio !== fresh.audio ||
      contentFields.some((key) => before[key] !== fresh[key] || before[key] !== plan[key]) ||
      plan.text !== fresh.synthesisText || JSON.stringify(before.references) !== JSON.stringify(fresh.references) ||
      JSON.stringify(before.references) !== JSON.stringify(plan.ids)) {
    throw new Error(`#${number} 正文或读音、合成输入或素材引用不符。`);
  }
  const bytes = readRecording(from, fresh);
  if (!before.playable || before.reusedFrom || !fresh.playable || fresh.reusedFrom ||
      !Number.isFinite(fresh.seconds) || fresh.seconds <= 0 || typeof fresh.spokenTranscript !== "string" ||
      typeof fresh.writtenTranscript !== "string" || fresh.writtenError || fresh.omniError) {
    throw new Error(`#${number} 候选缺少可播放音频或听写证据。`);
  }
  const heard = screenRecording(plan, { audio: fresh.audio, sha256: fresh.sha256 }, {
    acoustic: { transcript: fresh.spokenTranscript, seconds: fresh.seconds },
    written: { transcript: fresh.writtenTranscript },
    ...(typeof fresh.omniTranscript === "string" && models.omni && { omni: { transcript: fresh.omniTranscript } }),
  });
  const writtenAgrees = normalizedWriting(fresh.writtenTranscript) === normalizedWriting(before.source);
  const omniAgrees = heard.omniStatus === "matches" ||
    (heard.omniStatus === "ambiguous-particle" && isReviewedParticleSpelling(fresh.omniTranscript, before));
  if (!needsListen && (heard.spokenStatus !== "matches" || (heard.omniStatus !== "pending" && !omniAgrees) || !(writtenAgrees || omniAgrees))) {
    throw new Error(`#${number} 听写仍有差异，无法确认重录修正。`);
  }
  return { bytes, heard };
}

export function applyRevisions(currentDirectory, candidateDirectory, numbers, options = {}) {
  const { dryRun = false, planPath = resolve(candidateDirectory, "plan.json"), needsListen = [], feedbackPath } = options;
  const selected = new Set(numbers), requiresListening = new Set(needsListen);
  if (!numbers.length || selected.size !== numbers.length || !numbers.every((number) => numberPattern.test(number))) {
    throw new Error("请用四位试听编号明确指定需要套用的重录条目，每个编号只写一次。");
  }
  if (requiresListening.size !== needsListen.length || !needsListen.every((number) => selected.has(number))) {
    throw new Error("--needs-listen 必须是 --only 的子集，每个编号只写一次。");
  }
  const root = realpathSync(currentDirectory), from = realpathSync(candidateDirectory);
  if (root === from) throw new Error("正式试听目录和重录候选目录需分别指定。");
  const reviewPath = join(root, "review.json"), pagePath = join(root, "index.html");
  const original = readFileSync(reviewPath, "utf8"), current = JSON.parse(original.replace(/^\uFEFF/u, ""));
  const decisions = readFeedback(feedbackPath, current.batch);
  const candidate = readJson(join(from, "review.json")), plan = readJson(planPath);
  if (plan.model !== candidate.model || plan.voice !== candidate.voice ||
      ["acoustic", "acousticRevision", "written"].some((key) => !current.models[key] || current.models[key] !== candidate.models[key]) ||
      (current.models.omni && candidate.models.omni && current.models.omni !== candidate.models.omni)) {
    throw new Error("当前批次和候选的听写模型或合成来源不符。");
  }
  const models = { ...current.models, ...candidate.models };
  const oldRows = indexed(current.rows, (row) => row.number), newRows = indexed(candidate.rows, (row) => row.number);
  const entries = indexed(plan.entries, (row) => row.original);
  const changes = new Map();
  for (const number of [...numbers].sort()) {
    const before = oldRows.get(number), fresh = newRows.get(number);
    if (!before) throw new Error(`#${number} 不在当前试听清单中。`);
    const pendingListen = requiresListening.has(number);
    const verified = verifyCandidate(before, fresh, entries.get(number), from, models, pendingListen);
    readRecording(root, before);
    if (before.sha256 === fresh.sha256) {
      if (before.audio.startsWith("revision-") && before.synthesisText === fresh.synthesisText) continue;
      throw new Error(`#${number} 的候选与现用录音 SHA-256 相同。`);
    }
    if (current.rows.some((row) => row.sha256 === fresh.sha256)) throw new Error(`#${number} 的候选指纹属于其他素材。`);
    const decision = decisions.get(`${number}:${before.sha256}`);
    const humanRejected = decision?.status === "需修正" && decision.id === before.id;
    if (pendingListen && !humanRejected && (before.spokenStatus !== "differs" || before.writtenStatus !== "differs")) {
      throw new Error(`#${number} 的旧录音须有同一指纹的人审修正意见，或两路听写均有差异。`);
    }
    changes.set(number, { before, ...verified, pendingListen });
  }
  if (!changes.size) return { directory: null, applied: [] };

  const revisions = [...changes].map(([number, { before, heard, pendingListen }]) => ({ number,
    previousAudio: before.audio, previousSha256: before.sha256, sha256: heard.sha256, ...(pendingListen && { pendingListen }) }));
  const stem = `revision-${digest(json(revisions)).slice(0, 12)}`;
  let directory = stem;
  for (let suffix = 2; existsSync(join(root, directory)); suffix += 1) directory = `${stem}-${suffix}`;
  for (const item of revisions) item.audio = `${directory}/${String(Number(item.number)).padStart(3, "0")}.mp3`;
  if (dryRun) return { directory, applied: revisions };

  const published = new Map(revisions.map((item) => [item.number, item]));
  const rows = current.rows.map((row) => {
    const change = changes.get(row.number);
    if (!change) return row;
    const note = change.pendingListen ? "重录候选，模型听写待确认" : "重录候选，待人工确认";
    return { ...change.heard, audio: published.get(row.number).audio, queue: change.pendingListen ? "priority" : "focus",
      reasons: [...change.heard.reasons, note] };
  });
  const counts = Object.fromEntries(["priority", "focus", "regular", "reused", "pending"].map((queue) =>
    [queue, rows.filter((row) => row.queue === queue).length]));
  const next = json({ ...current, counts, models, rows });
  const page = reviewPage(current.batch, rows, models);
  const lockPath = join(root, ".n4-revision.lock");
  const lock = openSync(lockPath, "wx");
  const stagePath = join(root, directory);
  const pendingReview = join(stagePath, "review-next.json"), pendingPage = join(stagePath, "index-next.html");
  const previousReview = join(stagePath, "review-before.json");
  try {
    if (readFileSync(reviewPath, "utf8") !== original) throw new Error("试听清单已更新，请重新核对候选。");
    mkdirSync(stagePath);
    for (const { audio, number } of revisions) writeFileSync(join(root, audio), changes.get(number).bytes);
    writeFileSync(previousReview, original);
    if (existsSync(pagePath)) writeFileSync(join(stagePath, "index-before.html"), readFileSync(pagePath));
    writeFileSync(join(stagePath, "revisions.json"), json({ batch: current.batch, candidate: candidate.batch,
      model: candidate.model, voice: candidate.voice, models: candidate.models, revisions }));
    writeFileSync(pendingReview, next);
    writeFileSync(pendingPage, page);
    renameSync(pendingReview, reviewPath);
    try {
      renameSync(pendingPage, pagePath);
    } catch (error) {
      writeFileSync(pendingReview, original);
      renameSync(pendingReview, reviewPath);
      throw error;
    }
  } finally {
    closeSync(lock);
    unlinkSync(lockPath);
  }
  return { directory, applied: revisions };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    const { positionals, values } = parseArgs({ allowPositionals: true,
      options: { only: { type: "string" }, plan: { type: "string" }, feedback: { type: "string" },
        "dry-run": { type: "boolean" }, "needs-listen": { type: "string" } } });
    if (positionals.length !== 2 || !values.only) {
      throw new Error("用法 node tools/apply-n4-audio-revisions.mjs .local/当前批次 .local/候选批次 --only=0062,0100 [--needs-listen=0062] [--feedback=反馈文件] [--plan=PLAN] [--dry-run]");
    }
    const local = realpathSync(".local");
    if (!positionals.every((path) => inside(local, realpathSync(path)))) throw new Error("两个试听批次都应位于 .local 目录内。");
    console.log(JSON.stringify(applyRevisions(positionals[0], positionals[1], values.only.split(","),
      { planPath: values.plan, feedbackPath: values.feedback, dryRun: values["dry-run"], needsListen: values["needs-listen"]?.split(",") }), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
