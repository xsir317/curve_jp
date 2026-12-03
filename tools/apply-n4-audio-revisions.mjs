import { createHash } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";

import { reviewPage, screenRecording } from "./build-n4-audio-review.mjs";
import { looksLikeMp3 } from "./build-sentence-audio-review.mjs";
import { findApprovedKanaRecording } from "./n4-approved-kana.mjs";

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

function verifyCandidate(before, fresh, plan, from, models, needsListen, reviseSource) {
  const number = before.number;
  if (!fresh || !plan) throw new Error(`#${number} 缺少重录试听或合成清单。`);
  if (reviseSource) {
    const kind = before.id.split(".")[1];
    const identity = (row) => `n4.${kind}.${digest(JSON.stringify([kind, row.source, row.reading])).slice(0, 20)}`;
    if (!["word", "sentence"].includes(kind) || before.id !== identity(before) || fresh.id !== identity(fresh)) {
      throw new Error(`#${number} 的新旧正文或素材 ID 不符。`);
    }
  }
  if (plan.number !== Number(number) || fresh.audio !== `audio/${number}.mp3` || plan.audio !== fresh.audio ||
      contentFields.some((key) => fresh[key] !== plan[key] || (!reviseSource && before[key] !== plan[key])) ||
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
  const writtenAgrees = normalizedWriting(fresh.writtenTranscript) === normalizedWriting(plan.source);
  const omniAgrees = heard.omniStatus === "matches" ||
    (heard.omniStatus === "ambiguous-particle" && isReviewedParticleSpelling(fresh.omniTranscript, plan));
  if (!needsListen && (heard.spokenStatus !== "matches" || (heard.omniStatus !== "pending" && !omniAgrees) || !(writtenAgrees || omniAgrees))) {
    throw new Error(`#${number} 听写仍有差异，无法确认重录修正。`);
  }
  return { bytes, heard };
}

function validateSelection(numbers) {
  if (!numbers.length || new Set(numbers).size !== numbers.length || !numbers.every((number) => numberPattern.test(number))) {
    throw new Error("请用四位试听编号明确指定需要套用的重录条目，每个编号只写一次。");
  }
}

function restoresKatakana(before, text) {
  const words = before.source.match(/[ァ-ヺー]+(?:・[ァ-ヺー]+)*/gu) ?? [];
  return words.every((word) => text.includes(word)) && words.some((word) => {
    const kana = word.replace(/[ァ-ヶ]/gu, (character) => String.fromCharCode(character.charCodeAt(0) - 0x60));
    return word !== kana && !before.synthesisText?.includes(word) && before.synthesisText?.includes(kana);
  });
}

export function applyRevisions(currentDirectory, candidateDirectory, numbers, options = {}) {
  const { dryRun = false, planPath = resolve(candidateDirectory, "plan.json"), needsListen = [], sourceRevisions = [],
    katakanaRevisions = [], feedbackPath } = options;
  const requiresListening = new Set(needsListen), replaceSource = new Set(sourceRevisions), restoreSpelling = new Set(katakanaRevisions);
  validateSelection(numbers);
  if (requiresListening.size !== needsListen.length || !needsListen.every((number) => numbers.includes(number))) {
    throw new Error("--needs-listen 必须是 --only 的子集，每个编号只写一次。");
  }
  if (replaceSource.size !== sourceRevisions.length || !sourceRevisions.every((number) => numbers.includes(number))) {
    throw new Error("--source-revisions 必须是 --only 的子集，每个编号只写一次。");
  }
  if (restoreSpelling.size !== katakanaRevisions.length || !katakanaRevisions.every((number) => numbers.includes(number) && !replaceSource.has(number))) {
    throw new Error("--katakana-revisions 必须是 --only 的子集，且与正文修订使用不同的编号。");
  }
  const root = realpathSync(currentDirectory), from = realpathSync(candidateDirectory);
  if (root === from) throw new Error("正式试听目录和重录候选目录需分别指定。");
  const reviewPath = join(root, "review.json");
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
    const reviseSource = replaceSource.has(number) && fresh && before.id !== fresh.id;
    const decision = decisions.get(`${number}:${before.sha256}`);
    const humanRejected = decision?.status === "需修正" && decision.id === before.id;
    if (reviseSource && !humanRejected) throw new Error(`#${number} 的正文修订须有同一指纹的人审修正意见。`);
    const verified = verifyCandidate(before, fresh, entries.get(number), from, models, pendingListen, reviseSource);
    readRecording(root, before);
    if (before.sha256 === fresh.sha256) {
      if (before.audio.startsWith("revision-") && before.synthesisText === fresh.synthesisText) continue;
      throw new Error(`#${number} 的候选与现用录音 SHA-256 相同。`);
    }
    if (current.rows.some((row) => row.sha256 === fresh.sha256)) throw new Error(`#${number} 的候选指纹属于其他素材。`);
    const katakanaRevision = restoreSpelling.has(number);
    if (katakanaRevision && !restoresKatakana(before, fresh.synthesisText)) {
      throw new Error(`#${number} 的候选未恢复旧合成输入中改为平假名的原有片假名。`);
    }
    if (pendingListen && !humanRejected && !katakanaRevision && (before.spokenStatus !== "differs" || before.writtenStatus !== "differs")) {
      throw new Error(`#${number} 的旧录音须有同一指纹的人审修正意见，或两路听写均有差异。`);
    }
    const previousAssets = [...(before.previousAssets ?? [])];
    if (reviseSource) previousAssets.push({ source: before.source, reading: before.reading, sha256: before.sha256 });
    const note = pendingListen ? "重录候选，模型听写待确认" : "重录候选，待人工确认";
    changes.set(number, { before, bytes: verified.bytes, pendingListen,
      row: { ...verified.heard, queue: pendingListen ? "priority" : "focus",
        reasons: [...verified.heard.reasons, note, ...(katakanaRevision ? ["恢复原有片假名"] : [])],
        ...(previousAssets.length && { previousAssets }) } });
  }
  return publishRevisions(root, original, current, changes, dryRun, models, {
    candidate: candidate.batch, model: candidate.model, voice: candidate.voice, models: candidate.models,
  });
}

/** @param {string} currentDirectory @param {string[]} numbers @param {{ dryRun?: boolean, feedbackPath: string }} options */
export function applyApprovedKana(currentDirectory, numbers, options) {
  const { dryRun = false, feedbackPath } = options;
  validateSelection(numbers);
  if (!feedbackPath) throw new Error("复用定稿需要本批反馈文件，以保留已确认的录音。");
  const root = realpathSync(currentDirectory);
  const original = readFileSync(join(root, "review.json"), "utf8"), current = JSON.parse(original.replace(/^\uFEFF/u, ""));
  const decisions = readFeedback(feedbackPath, current.batch);
  const currentRows = indexed(current.rows, (row) => row.number);
  const changes = new Map();
  for (const number of [...numbers].sort()) {
    const before = currentRows.get(number);
    if (!before) throw new Error(`#${number} 不在当前试听清单中。`);
    const approved = findApprovedKanaRecording(process.cwd(), before);
    if (!approved) throw new Error(`#${number} 没有读音一致的五十音定稿。`);
    const { reusedFrom, bytes } = approved;
    if (before.reusedFrom?.kind === "kana" && before.sha256 === reusedFrom.sha256) {
      if (["id", "path", "sha256"].some((key) => before.reusedFrom[key] !== reusedFrom[key])) {
        throw new Error(`#${number} 的已审五十音录音来源不符。`);
      }
      readRecording(root, before);
      continue;
    }
    const decision = decisions.get(`${number}:${before.sha256}`);
    if (decision && decision.id !== before.id) throw new Error(`#${number} 的反馈素材 ID 不符。`);
    if (decision?.status === "通过" || before.reusedFrom) throw new Error(`#${number} 已人工通过，保留现用版本。`);
    readRecording(root, before);
    const row = { ...before, sha256: reusedFrom.sha256, reusedFrom, queue: "reused", synthesisText: null,
      seconds: null, playable: true, spokenTranscript: null, spokenStatus: "pending", writtenTranscript: null,
      writtenStatus: "pending", writtenError: null, omniTranscript: null, omniStatus: "pending", omniError: null,
      omniEligible: false, spokenEvidence: null, writtenVariantConfirmed: false, multiReadingConfirmed: false, reasons: [] };
    changes.set(number, { before, bytes, row });
  }
  return publishRevisions(root, original, current, changes, dryRun, current.models, { source: "approved-kana" });
}

function publishRevisions(root, original, current, changes, dryRun, models, provenance) {
  if (!changes.size) return { directory: null, applied: [] };

  const revisions = [...changes].map(([number, { before, row, pendingListen }]) => ({ number,
    previousAudio: before.audio, previousSha256: before.sha256, sha256: row.sha256,
    ...(pendingListen && { pendingListen }), ...(row.reusedFrom && { reusedFrom: row.reusedFrom }) }));
  const stem = `revision-${digest(json(revisions)).slice(0, 12)}`;
  let directory = stem;
  for (let suffix = 2; existsSync(join(root, directory)); suffix += 1) directory = `${stem}-${suffix}`;
  for (const item of revisions) item.audio = `${directory}/${String(Number(item.number)).padStart(3, "0")}.mp3`;
  if (dryRun) return { directory, applied: revisions };

  const published = new Map(revisions.map((item) => [item.number, item]));
  const rows = current.rows.map((row) => {
    const change = changes.get(row.number);
    return change ? { ...change.row, audio: published.get(row.number).audio } : row;
  });
  const counts = Object.fromEntries(["priority", "focus", "regular", "reused", "pending"].map((queue) =>
    [queue, rows.filter((row) => row.queue === queue).length]));
  const next = json({ ...current, counts, models, rows });
  const page = reviewPage(current.batch, rows, models);
  const reviewPath = join(root, "review.json"), pagePath = join(root, "index.html");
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
    writeFileSync(join(stagePath, "revisions.json"), json({ batch: current.batch, ...provenance, revisions }));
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
        "dry-run": { type: "boolean" }, "needs-listen": { type: "string" }, "source-revisions": { type: "string" },
        "katakana-revisions": { type: "string" }, "reuse-kana": { type: "boolean" } } });
    if (positionals.length !== (values["reuse-kana"] ? 1 : 2) || !values.only ||
        (values["reuse-kana"] && (!values.feedback || values.plan || values["needs-listen"] || values["source-revisions"] || values["katakana-revisions"]))) {
      throw new Error("用法 node tools/apply-n4-audio-revisions.mjs .local/当前批次 [.local/候选批次 | --reuse-kana] --only=0062 [--needs-listen=0062] [--source-revisions=0062] [--katakana-revisions=0062] [--feedback=反馈文件] [--plan=PLAN] [--dry-run]");
    }
    const local = realpathSync(".local");
    if (!positionals.every((path) => inside(local, realpathSync(path)))) throw new Error("试听批次应位于 .local 目录内。");
    const numbers = values.only.split(","), common = { feedbackPath: values.feedback, dryRun: values["dry-run"] };
    const result = values["reuse-kana"] ? applyApprovedKana(positionals[0], numbers, common) :
      applyRevisions(positionals[0], positionals[1], numbers,
        { ...common, planPath: values.plan, needsListen: values["needs-listen"]?.split(","),
          sourceRevisions: values["source-revisions"]?.split(","), katakanaRevisions: values["katakana-revisions"]?.split(",") });
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
