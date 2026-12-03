import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { pathToFileURL } from "node:url";

import { dashScope, looksLikeMp3, phoneticRequest, phoneticTranscript, recognitionRequest, runAudioJobs } from "./build-sentence-audio-review.mjs";
import { verifyApprovedKanaRecording } from "./n4-approved-kana.mjs";

const shaPattern = /^[0-9a-f]{64}$/u;
const acousticModel = "shrippen/kaiwa-kana-ctc";
const acousticRevision = "99dd836ea672ee18abc88c7d6bb54fbbd187835b";
const writtenModel = recognitionRequest(Buffer.alloc(0)).model;
const writtenEndpoint = "/api/v1/services/aigc/multimodal-generation/generation";
const omniModel = phoneticRequest(Buffer.alloc(0)).model;
const omniPromptHash = createHash("sha256").update(JSON.stringify(phoneticRequest(Buffer.alloc(0)))).digest("hex").slice(0, 12);
const writtenRecognizer = {
  model: writtenModel,
  cachePrefix: writtenModel,
  async transcribe(call, clip) {
    const result = await call(writtenEndpoint, recognitionRequest(clip));
    const transcript = result.output?.text;
    if (typeof transcript !== "string") throw new Error("识别接口未返回转写。");
    return transcript;
  },
};
const omniRecognizer = {
  model: omniModel,
  cachePrefix: `${omniModel}-${omniPromptHash}`,
  transcribe: (call, clip) => phoneticTranscript(clip, call),
};
const riskLabels = {
  "numeric-or-time": "数字、数量或时间",
  "known-multi-reading": "有常见的其他读法",
  "lexical-ha-he": "词内有「は」或「へ」",
  "unverified-pronunciation": "实音参考有疑问",
  "reviewed-pronunciation-reference": "实音参照已逐句校对，录音待确认",
};
const queueLabels = {
  priority: "优先人工听",
  focus: "重点人工听",
  regular: "双模型一致，供抽检",
  reused: "已审复用",
  pending: "待补音频或识别",
};
const normalizeWriting = (value) => value.normalize("NFKC").replace(/[\p{P}\s]/gu, "");
const normalizeKana = (value) => normalizeWriting(value).replace(/[ァ-ヶ]/gu, (char) => String.fromCharCode(char.charCodeAt(0) - 0x60));
const kanaPattern = /^[ぁ-ゖー]+$/u;
const phoneticParticle = { は: "わ", へ: "え", を: "お" };
const longVowels = [
  ["あかがさざただなはばぱまゃやらゎわぁ", "あ"],
  ["いきぎしじちぢにひびぴみりぃゐ", "い"],
  ["うくぐすずつづぬふぶぷむゅゆるぅゔ", "う"],
  ["えけげせぜてでねへべぺめれぇゑ", "えい"],
  ["おこごそぞとどのほぼぽもょよろぉ", "おう"],
];

/** @typedef {{ transcript?: string, error?: string, seconds?: number }} Transcript */

function compareSpoken(entry, transcript) {
  if (!entry.expected || entry.readingNeedsReview) return "reference-uncertain";
  const heard = normalizeKana(transcript);
  if (!kanaPattern.test(heard) || /[\p{Script=Han}\p{Number}]/u.test(transcript)) return "unverifiable";
  const expected = normalizeKana(entry.expected);
  const reading = normalizeKana(entry.reading);
  if (heard.length !== expected.length) return "differs";
  let ambiguousParticle = false;
  for (const [index, char] of [...heard].entries()) {
    if (char === expected[index]) continue;
    if (reading.length === expected.length && char === reading[index] && phoneticParticle[char] === expected[index]) {
      if (char !== "を") ambiguousParticle = true;
      continue;
    }
    if (char === "ー" && index > 0 && longVowels.some(([before, after]) => before.includes(heard[index - 1]) && after.includes(expected[index]))) continue;
    return "differs";
  }
  return ambiguousParticle ? "ambiguous-particle" : "matches";
}

/** @param {{acoustic?: Transcript, written?: Transcript, omni?: Transcript}} transcripts */
export function screenRecording(entry, clip, transcripts) {
  const { acoustic, written, omni } = transcripts;
  if (clip && entry.reusedFrom && clip.sha256 !== entry.reusedFrom.sha256) {
    throw new Error(`#${entry.original} 的复用录音 SHA-256 与审核记录不符。`);
  }
  const playable = Boolean(clip && acoustic && !acoustic.error && acoustic.seconds > 0);
  const spokenTranscript = acoustic?.transcript ?? null;
  const writtenTranscript = written?.transcript ?? null;
  const omniTranscript = omni?.transcript ?? null;
  const writtenError = written?.error ?? null;
  const omniError = omni?.error ?? null;
  const spokenStatus = playable ? compareSpoken(entry, spokenTranscript) : "pending";
  const writtenStatus = writtenError ? "error" : typeof writtenTranscript === "string" ?
    (normalizeWriting(writtenTranscript) === normalizeWriting(entry.source) ? "matches" : "differs") : "pending";
  const risks = Object.keys(riskLabels).filter((key) => entry.riskFlags?.includes(key));
  const reading = normalizeKana(entry.reading);
  const expected = normalizeKana(entry.expected ?? "");
  if (!risks.includes("lexical-ha-he") && reading.length === expected.length &&
      [...expected].some((char, index) => /[はへ]/u.test(char) && reading[index] === char)) {
    risks.push("lexical-ha-he");
  }
  const omniStatus = omniError ? "error" : typeof omniTranscript === "string" ? compareSpoken(entry, omniTranscript) : "pending";
  const multiReadingConfirmed = risks.length === 1 && risks[0] === "known-multi-reading" &&
    spokenStatus === "matches" && normalizeKana(spokenTranscript) === expected && writtenStatus === "matches" &&
    (omniStatus === "pending" || omniStatus === "matches");
  const reasons = multiReadingConfirmed ? [] : risks.map((key) => riskLabels[key]);
  const omniExact = omniStatus === "matches" && normalizeKana(omniTranscript) === expected;
  const lowRisk = playable && !entry.reusedFrom && !reasons.length;
  const checkSpokenDiscrepancy = lowRisk && writtenStatus === "matches" && ["differs", "unverifiable"].includes(spokenStatus);
  const checkWrittenDiscrepancy = lowRisk && writtenStatus === "differs" && spokenStatus === "matches";
  const omniEligible = checkSpokenDiscrepancy || checkWrittenDiscrepancy;
  const writtenVariantConfirmed = checkWrittenDiscrepancy && omniExact;
  const spokenEvidence = spokenStatus === "matches" ? "acoustic" : checkSpokenDiscrepancy && omniExact ? "omni" : null;

  let queue;
  if (!clip || !playable || (!entry.reusedFrom && writtenStatus === "pending")) {
    queue = "pending";
    if (!clip) reasons.push("录音尚未就绪");
    else if (!playable) reasons.push(acoustic?.error ? "解码或本地识别异常" : "未完成音频解码验证");
    if (clip && !entry.reusedFrom && writtenStatus === "pending") reasons.push("文字听写未完成");
  } else if (entry.reusedFrom) {
    queue = "reused";
  } else {
    const spokenFlags = {
      differs: "实音听写与参考有差异",
      "ambiguous-particle": "助词仅听写出正写，无法确认实音",
      "reference-uncertain": "朗读实音参考未锁定",
      unverifiable: "没有可用于对比的直接假名听写",
    };
    const needsSpeechReview = !spokenEvidence || (omniStatus !== "pending" && omniStatus !== "matches" && spokenEvidence === "acoustic");
    if (spokenFlags[spokenStatus] && needsSpeechReview) reasons.push(spokenFlags[spokenStatus]);
    if (writtenError) reasons.push("文字听写失败，待人工确认");
    else if (writtenStatus !== "matches" && !writtenVariantConfirmed) reasons.push("文字听写与原文有差异");
    if (omniError) reasons.push("云端盲听失败，待人工确认");
    else if (omniStatus !== "pending" && spokenEvidence === "acoustic" && omniStatus !== "matches") reasons.push("本地与云端假名听写有差异");
    const reviewedReference = entry.riskFlags?.includes("reviewed-pronunciation-reference");
    queue = needsSpeechReview || reviewedReference || writtenError || omniError ? "priority" : reasons.length ? "focus" : "regular";
  }
  return {
    id: entry.id, number: entry.original, references: entry.ids, source: entry.source,
    reading: entry.reading, expected: entry.expected, zh: entry.zh, synthesisText: entry.text,
    audio: clip?.audio ?? null, sha256: clip?.sha256 ?? null, seconds: acoustic?.seconds ?? null, playable,
    spokenTranscript, spokenStatus, writtenTranscript, writtenStatus, writtenError, omniTranscript, omniStatus, omniError, omniEligible,
    spokenEvidence, writtenVariantConfirmed, multiReadingConfirmed, queue, reasons,
    ...(entry.reusedFrom && { reusedFrom: entry.reusedFrom }),
  };
}

/** @param {Parameters<typeof screenRecording>[0][]} entries */
export function buildReviewRows(entries, clips, acoustic, written, omni = new Map()) {
  return entries.map((entry) => {
    const clip = clips.get(entry.id);
    return screenRecording(entry, clip, { acoustic: acoustic.get(clip?.sha256), written: written.get(clip?.sha256), omni: omni.get(clip?.sha256) });
  });
}

const escape = (value) => String(value ?? "").replace(/[&<>"']/gu, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[char]);

export function reviewPage(batch, rows, models) {
  const ordered = Object.keys(queueLabels).flatMap((queue) => rows.filter((row) => row.queue === queue));
  const counts = Object.fromEntries(Object.keys(queueLabels).map((queue) => [queue, rows.filter((row) => row.queue === queue).length]));
  const cards = ordered.map((row) => {
    const kanaReuse = row.reusedFrom?.kind === "kana";
    return `
<article id="clip-${escape(row.number)}" data-number="${escape(row.number)}" data-id="${escape(row.id)}" data-sha="${escape(row.sha256)}" data-queue="${row.queue}"${isDoubt(row.queue) ? "" : " hidden"}>
  <h2>#${escape(row.number)} · ${escape(row.id)}</h2>
  <p class="tag">${queueLabels[row.queue]}${row.reasons.length ? ` · ${escape(row.reasons.join("、"))}` : ""}</p>
  <p lang="ja" class="jp">${escape(row.source)}</p><p>${escape(row.zh)}</p>
  <dl><dt>假名正写</dt><dd lang="ja">${escape(row.reading)}</dd><dt>朗读实音</dt><dd lang="ja">${escape(row.expected ?? "待确认")}</dd>
  ${kanaReuse ? "" : `<dt>本地声学假名</dt><dd lang="ja">${escape(row.spokenTranscript || "无有效输出")}</dd><dt>模型文字听写</dt><dd lang="ja">${escape(row.writtenTranscript || row.writtenError || "无有效输出")}</dd>`}
  ${row.omniTranscript !== null || row.omniError ? `<dt>云端盲听假名</dt><dd lang="ja">${escape(row.omniTranscript || row.omniError || "无有效输出")}</dd>` : ""}</dl>
  ${row.playable ? `<audio controls preload="none" src="${escape(row.audio)}"></audio>` : "<p>录音待验证</p>"}
  ${row.playable && row.queue !== "reused" ? reviewControls(row.number) : ""}
  <details><summary>录音记录</summary>${kanaReuse ? "" : `<p>合成输入 <span lang="ja">${escape(row.synthesisText)}</span></p>`}
  ${row.spokenEvidence === "omni" ? "<p>独立云端实音与文字听写相符。保留本地声学差异，供抽检时比对。</p>" : ""}
  ${row.writtenVariantConfirmed ? "<p>本地和云端的直接假名听写均对上实音。保留文字听写的表记差异，供抽检时比对。</p>" : ""}
  ${row.multiReadingConfirmed ? "<p>本地直接假名与预期实音逐字相符，独立文字听写也与原文一致。</p>" : ""}
  ${kanaReuse ? `<p>复用已审五十音录音 <code>${escape(row.reusedFrom.id)}</code></p>` : row.reusedFrom ? `<p>复用 N5 #${escape(row.reusedFrom.number)}</p>` : ""}
  <p>引用 ${escape(row.references.map(({ id }) => id).join("、"))}</p><p>SHA-256 <code>${escape(row.sha256)}</code></p></details>
</article>`;
  }).join("");
  const options = Object.entries(queueLabels).map(([queue, label]) => `<option value="${queue}">${label}（${counts[queue]}）</option>`).join("");
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>N4 配音试听</title><style>
body{font:1rem/1.5 system-ui,sans-serif;color:#1b2927;background:#f9f8f4;max-width:50rem;margin:2rem auto;padding:0 1rem}h2{font-size:1.15rem;overflow-wrap:anywhere}p{margin:.45rem 0}.jp{font-size:1.35rem}.tag,summary{color:#425958}input[type=search],select,textarea,button{box-sizing:border-box;font:inherit;padding:.38rem .6rem}button,summary{cursor:pointer}button[aria-pressed=true]{background:#234c48;color:#fff}audio{width:min(100%,32rem);display:block;margin:.75rem 0}article{border-block-start:1px solid #d5dcd8;padding:.7rem 0 1rem}dl{display:grid;grid-template-columns:max-content 1fr;gap:.25rem .65rem}dd{margin:0}code,dd{overflow-wrap:anywhere}textarea{display:block;width:min(100%,32rem);margin:.25rem 0 .7rem}.toolbar{display:flex;gap:.5rem;flex-wrap:wrap;align-items:center;margin:.8rem 0}.actions{display:flex;gap:.35rem;flex-wrap:wrap;margin-bottom:.55rem}</style></head>
<body data-batch="${escape(batch)}"><h1>N4 配音试听</h1>
<p>${rows.length} 段录音中，${counts.priority + counts.focus} 段有疑问。普通录音可另行抽检。重生成后沿用原编号，试听意见按音频指纹关联。</p>
<p>实音采用 ${escape(models.acoustic ?? "本地声学模型")} 的直接假名。${escape(models.written)} 的汉字听写用于核对文字。${models.omni ? `部分普通录音另由 ${escape(models.omni)} 盲听复筛。` : ""}</p>
<div class="toolbar"><label>显示 <select id="queue"><option value="doubts">疑问（${counts.priority + counts.focus}）</option>${options}<option value="all">全部</option></select></label>
<label><input type="checkbox" id="pending">只看未记录意见</label><label>查找 <input type="search" id="search" placeholder="编号、素材 ID 或日文"></label>
<button id="export" type="button">导出复核结论</button></div><p id="count" aria-live="polite"></p>${cards}
<script>
const cards=[...document.querySelectorAll("article")], queue=document.querySelector("#queue"), search=document.querySelector("#search"), pending=document.querySelector("#pending"), count=document.querySelector("#count");
const batch=document.body.dataset.batch;
const storageKey="curve:n4-audio-review:"+batch;
let reviews={};try{reviews=JSON.parse(localStorage.getItem(storageKey))||{}}catch{}
const keyOf=(card)=>card.dataset.number+":"+card.dataset.sha;
function update(){
  const term=search.value.trim().normalize("NFKC").toLowerCase().replace(/^#/,"");
  let visible=0;
  for(const card of cards){
    const {number,queue:group}=card.dataset;
    const match=term ? (/^\\d+$/.test(term) ? Number(term)===Number(number) : card.textContent.normalize("NFKC").toLowerCase().includes(term)) :
      (queue.value==="all" || queue.value===group || (queue.value==="doubts" && (group==="priority" || group==="focus")));
    card.hidden=!match || (pending.checked && Boolean(reviews[keyOf(card)]?.status));
    if(!card.hidden) visible++;
  }
  count.textContent="显示 "+visible+" 段 · 已记录 "+Object.values(reviews).filter(item=>item.status).length+" 条结论";
}
for(const card of cards){
  const note=card.querySelector("textarea"), buttons=[...card.querySelectorAll("button[data-status]")];
  if(!note) continue;
  const key=keyOf(card);
  let status=reviews[key]?.status||"";
  note.value=reviews[key]?.note||"";
  const paint=()=>{for(const button of buttons){if(button.dataset.status)button.setAttribute("aria-pressed",String(button.dataset.status===status));else button.disabled=!status&&!note.value}};
  const save=()=>{if(status||note.value.trim())reviews[key]={id:card.dataset.id,number:card.dataset.number,sha256:card.dataset.sha,status,note:note.value.trim()};else delete reviews[key];try{localStorage.setItem(storageKey,JSON.stringify(reviews))}catch{}paint();update()};
  for(const button of buttons) button.onclick=()=>{status=button.dataset.status;if(!status)note.value="";save()};
  note.oninput=save;paint();
}
search.oninput=queue.onchange=pending.onchange=update;
document.querySelector("#export").onclick=()=>{const blob=new Blob([JSON.stringify({batch,reviews:Object.values(reviews)},null,2)+"\\n"],{type:"application/json"});const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=batch+"-feedback.json";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)};
document.addEventListener("play",(event)=>{if(event.target instanceof HTMLAudioElement)for(const clip of document.querySelectorAll("audio"))if(clip!==event.target)clip.pause()},true);
function openAnchor(){const card=document.getElementById(location.hash.slice(1));if(card?.dataset.number){search.value=card.dataset.number;pending.checked=false;update();card.scrollIntoView()}}
window.onhashchange=openAnchor;update();openAnchor();
</script></body></html>\n`;
}

const isDoubt = (queue) => queue === "priority" || queue === "focus";

const feedbackIdentity = ({ number, id, sha256 }) => JSON.stringify([number, id, sha256]);

function readShortWordPolicy(path, batch) {
  if (path === undefined) return null;
  if (typeof path !== "string" || !path) throw new Error("短词复核需指定本批导出的反馈文件。");
  const local = realpathSync(".local"), file = realpathSync(resolve(path));
  const location = relative(local, file);
  if (!location || isAbsolute(location) || location === ".." || location.startsWith(`..${sep}`)) {
    throw new Error("短词复核反馈文件应位于 .local 目录内。");
  }
  const feedback = readJson(file);
  if (feedback?.batch !== batch || !Array.isArray(feedback.reviews)) throw new Error("短词复核反馈的试听批次或格式不符。");
  const approvals = new Set(), seen = new Set();
  for (const decision of feedback.reviews) {
    if (!decision || typeof decision.number !== "string" || !/^\d{4}$/u.test(decision.number) ||
        typeof decision.id !== "string" || !decision.id || typeof decision.sha256 !== "string" || !shaPattern.test(decision.sha256) ||
        !["通过", "需修正", "待确认", ""].includes(decision.status)) throw new Error("短词复核反馈条目格式无效。");
    const key = `${decision.number}:${decision.sha256}`;
    if (seen.has(key)) throw new Error(`#${decision.number} 的短词复核反馈指纹重复。`);
    seen.add(key);
    if (decision.status === "通过") approvals.add(feedbackIdentity(decision));
  }
  return { path: `.local/${location.split(sep).join("/")}`, approvals };
}

function applyShortWordPolicy(rows, policy) {
  if (!policy) return rows;
  return rows.map((row) => {
    if (row.queue !== "regular" || !row.id.startsWith("n4.word.") || policy.approvals.has(feedbackIdentity(row))) return row;
    const reading = normalizeKana(row.reading);
    if (!kanaPattern.test(reading) || reading.length > 4) return row;
    return { ...row, queue: "focus", reasons: [...row.reasons, "四个假名及以下，待人工复听"] };
  });
}

function reviewControls(number) {
  return `<label for="note-${escape(number)}">试听意见</label><textarea rows="2" id="note-${escape(number)}"></textarea>
  <div class="actions">${["通过", "需修正", "待确认"].map((status) => `<button type="button" aria-pressed="false" data-status="${status}">${status}</button>`).join("")}<button type="button" data-status="">清除意见</button></div>`;
}

const readJson = (path) => JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/u, ""));

function writeAtomic(path, data) {
  const temporary = path + ".part";
  writeFileSync(temporary, data);
  renameSync(temporary, path);
}

function loadEntries(plan) {
  if (!Array.isArray(plan.entries) || !plan.entries.length) throw new Error("配音清单应包含至少一条素材。");
  const ids = new Set(), numbers = new Set();
  for (const row of plan.entries) {
    if (!row || typeof row.id !== "string" || !row.id || !/^\d{4}$/u.test(row.original) ||
      !Number.isSafeInteger(row.number) || row.number < 1 || Number(row.original) !== row.number ||
      numbers.has(row.number) || ids.has(row.id) || row.audio !== `audio/${row.original}.mp3` ||
      [row.source, row.reading, row.zh, row.text].some((value) => typeof value !== "string") ||
      (row.expected !== null && (typeof row.expected !== "string" || !kanaPattern.test(normalizeKana(row.expected)))) ||
      !Array.isArray(row.ids) || row.ids.some((reference) => typeof reference?.id !== "string" || reference.number !== row.original) ||
      (row.reusedFrom && !shaPattern.test(row.reusedFrom.sha256))) throw new Error(`素材 #${row?.original ?? "?"} 的编号、音频路径或正文格式有误。`);
    numbers.add(row.number);
    ids.add(row.id);
  }
  return plan.entries;
}

function loadAcoustic(path) {
  if (!path || !existsSync(path)) return new Map();
  const report = readJson(path);
  if (report.model !== acousticModel || report.revision !== acousticRevision || !Array.isArray(report.rows)) {
    throw new Error("声学听写报告需来自固定版本的 kaiwa-kana-ctc。");
  }
  if (report.rows.some((row) => !shaPattern.test(row?.sha256) || typeof row.transcript !== "string")) throw new Error("声学报告含无效的音频指纹或转写。");
  return new Map(report.rows.map((row) => [row.sha256, row]));
}

function findClips(entries, output, audioDir) {
  const clips = new Map(), unique = new Map();
  for (const entry of entries) {
    const staged = resolve(output, entry.audio);
    const legacyPath = audioDir && `${audioDir}/${String(entry.number).padStart(3, "0")}.mp3`;
    const path = !existsSync(staged) && legacyPath ? legacyPath : entry.audio;
    const fullPath = resolve(output, path);
    if (!existsSync(fullPath)) continue;
    const bytes = readFileSync(fullPath);
    if (!looksLikeMp3(bytes)) continue;
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    clips.set(entry.id, { sha256, audio: path });
    if (!entry.reusedFrom && !unique.has(sha256)) unique.set(sha256, fullPath);
  }
  return { clips, unique };
}

function restoreRevisions(output, batch, reviewPath, rows, models) {
  if (!existsSync(reviewPath)) return { rows, models };
  const previous = readJson(reviewPath);
  const active = previous.rows?.filter((row) => typeof row?.audio === "string" && row.audio.startsWith("revision-")) ?? [];
  if (!active.length) return { rows, models };
  if (previous.batch !== batch || !previous.models || Object.entries(models).some(([key, value]) => previous.models[key] !== value)) {
    throw new Error("现用重录候选的试听批次或听写模型不符，请先核对已选版本。");
  }
  const baseline = new Map(rows.map((row) => [row.number, row]));
  const root = realpathSync(output), revisions = new Map();
  for (const row of active) {
    const original = baseline.get(row.number);
    if (!original || revisions.has(row.number) || ["id", "source", "reading", "expected"].some((key) => original[key] !== row[key])) {
      throw new Error(`#${row.number} 的现用重录编号、正文或读音与本次清单不符。`);
    }
    const path = row.audio.match(/^revision-[a-f0-9]{12}(?:-\d+)?\/(\d{3,4})\.mp3$/u);
    const kanaReuse = row.queue === "reused" && row.reusedFrom?.kind === "kana";
    if (path?.[1] !== String(Number(row.number)).padStart(3, "0") || !row.playable || (!kanaReuse && !isDoubt(row.queue))) {
      throw new Error(`#${row.number} 的现用重录路径或复听状态无效。`);
    }
    const file = resolve(root, row.audio);
    if (!existsSync(file)) throw new Error(`#${row.number} 的现用重录文件不存在。`);
    const physical = realpathSync(file), location = relative(root, physical);
    if (!location || isAbsolute(location) || location === ".." || location.startsWith(`..${sep}`)) {
      throw new Error(`#${row.number} 的现用重录文件不在试听目录内。`);
    }
    const bytes = readFileSync(physical);
    if (!looksLikeMp3(bytes) || !shaPattern.test(row.sha256) || createHash("sha256").update(bytes).digest("hex") !== row.sha256) {
      throw new Error(`#${row.number} 的现用重录文件不是有效 MP3 或 SHA-256 不符。`);
    }
    if (kanaReuse && (row.sha256 !== row.reusedFrom.sha256 || !verifyApprovedKanaRecording(process.cwd(), row))) {
      throw new Error(`#${row.number} 的已审五十音录音来源无法核验。`);
    }
    revisions.set(row.number, { ...row, references: original.references });
  }
  return { rows: rows.map((row) => revisions.get(row.number) ?? row), models: { ...previous.models, ...models } };
}

function previousFailures(path, model) {
  if (!existsSync(path)) return new Map();
  const report = readJson(path);
  if (report.model !== model || !Array.isArray(report.results)) return new Map();
  return new Map(report.results.flatMap((row) => row?.model === model && shaPattern.test(row.sha256) && typeof row.error === "string"
    ? [[row.sha256, row]] : []));
}

export async function recognize(unique, output, recognizer, {
  run, jobs, failures, createCall = () => dashScope({ requestGapMs: 200 }),
}) {
  const results = new Map();
  const directory = resolve(output, "recognition-cache");
  mkdirSync(directory, { recursive: true });
  const cache = (sha) => resolve(directory, `${recognizer.cachePrefix}-${sha}.json`);
  for (const sha of unique.keys()) {
    if (existsSync(cache(sha))) {
      const row = readJson(cache(sha));
      if (row.model === recognizer.model && row.sha256 === sha && typeof row.transcript === "string") {
        results.set(sha, row);
        continue;
      }
    }
    const failure = failures.get(sha);
    if (failure) results.set(sha, failure);
  }
  const tasks = [...unique].filter(([sha]) => !results.has(sha));
  if (!run || !tasks.length) return { results };
  const call = createCall();
  let fatal, completed = 0;
  console.log(`${recognizer.model}：待识别 ${tasks.length} 段，已缓存 ${results.size} 段。`);
  await runAudioJobs(tasks, jobs, async ([sha, path]) => {
    if (fatal) return;
    try {
      const transcript = await recognizer.transcribe(call, readFileSync(path));
      const row = { model: recognizer.model, sha256: sha, transcript };
      writeAtomic(cache(sha), JSON.stringify(row));
      results.set(sha, row);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const failure = { model: recognizer.model, sha256: sha, error: message };
      results.set(sha, failure);
      failures.set(sha, failure);
      if (/HTTP (?:401|403)\b|AllocationQuota|InsufficientQuota|Arrearage/iu.test(message)) fatal = message;
      console.error(`${sha.slice(0, 12)} ${message}`);
    }
    if (++completed % 50 === 0) console.log(`${recognizer.model} 已处理 ${completed}/${tasks.length} 段。`);
  });
  return { results, fatal };
}

async function main() {
  const [input, directory, ...flags] = process.argv.slice(2);
  if (!input || !directory || flags.some((flag) => !["--written", "--omni"].includes(flag) && !/^--(?:acoustic|audio-dir|jobs|watch-count|short-word-feedback)=.+$/u.test(flag))) {
    throw new Error("用法 node --env-file=.env tools/build-n4-audio-review.mjs PLAN .local/OUTPUT [--written] [--omni] [--acoustic=REPORT] [--audio-dir=cosy-pilot] [--jobs=8] [--watch-count=录音件数] [--short-word-feedback=.local/FEEDBACK]");
  }
  const value = (key) => flags.find((flag) => flag.startsWith(`--${key}=`))?.slice(key.length + 3);
  const jobs = Number(value("jobs") ?? 8);
  if (!Number.isInteger(jobs) || jobs < 1 || jobs > 16) throw new Error("并行数范围为 1 至 16。");
  const audioDir = value("audio-dir");
  if (audioDir && !/^[a-z0-9][a-z0-9-]*$/u.test(audioDir)) throw new Error("旧合成器音频目录应为批次内的单层目录。");
  const output = resolve(directory);
  const subpath = relative(resolve(".local"), output);
  if (!subpath || subpath === ".." || subpath.startsWith(`..${sep}`) || resolve(".local", subpath) !== output) throw new Error("试听产物应写在 .local 的批次目录中。");
  const plan = readJson(input);
  const entries = loadEntries(plan);
  const watchCount = Number(value("watch-count") ?? 0);
  if (!Number.isInteger(watchCount) || watchCount < 0 || watchCount > entries.length) throw new Error("观察件数不可超过配音清单中的录音数。");
  const batch = subpath.split(sep).join("-");
  mkdirSync(output, { recursive: true });
  const acousticPath = value("acoustic") ?? resolve(output, "kana-recognition.json");
  const listenWritten = flags.includes("--written"), listenOmni = flags.includes("--omni");
  const writtenPath = resolve(output, "written-batch.json"), omniPath = resolve(output, "omni-batch.json");
  const reviewPath = resolve(output, "review.json");
  const previousPolicy = existsSync(reviewPath) ? readJson(reviewPath).shortWordFeedback : undefined;
  const shortWordPolicy = readShortWordPolicy(value("short-word-feedback") ?? previousPolicy, batch);
  const writtenFailures = listenWritten ? new Map() : previousFailures(writtenPath, writtenModel);
  const omniFailures = listenOmni ? new Map() : previousFailures(omniPath, omniModel);
  let lastProgressAt = Date.now(), lastAudioCount = -1, lastAcousticCount = -1;
  while (true) {
    const { clips, unique } = findClips(entries, output, audioDir);
    const acoustic = loadAcoustic(acousticPath);
    if (lastAudioCount !== clips.size || (listenOmni && lastAcousticCount !== acoustic.size)) {
      lastProgressAt = Date.now();
      lastAudioCount = clips.size;
      lastAcousticCount = acoustic.size;
      const { results: written, fatal: writtenFatal } = await recognize(unique, output, writtenRecognizer,
        { run: listenWritten, jobs, failures: writtenFailures });
      const base = buildReviewRows(entries, clips, acoustic, written);
      const omniUnique = new Map(base.filter(({ omniEligible }) => omniEligible).map(({ sha256 }) => [sha256, unique.get(sha256)]));
      const { results: omni, fatal: omniFatal } = await recognize(omniUnique, output, omniRecognizer,
        { run: listenOmni && !writtenFatal, jobs, failures: omniFailures });
      const freshModels = { acoustic: acousticModel, acousticRevision, written: writtenModel, ...(omni.size && { omni: omniModel }) };
      const freshRows = buildReviewRows(entries, clips, acoustic, written, omni);
      const { rows: restoredRows, models } = restoreRevisions(output, batch, reviewPath, freshRows, freshModels);
      const rows = applyShortWordPolicy(restoredRows, shortWordPolicy);
      const counts = Object.fromEntries(Object.keys(queueLabels).map((queue) => [queue, rows.filter((row) => row.queue === queue).length]));
      writeAtomic(writtenPath, JSON.stringify({ model: writtenModel, results: [...written.values()] }, null, 2) + "\n");
      if (omni.size) writeAtomic(omniPath, JSON.stringify({ model: omniModel, results: [...omni.values()] }, null, 2) + "\n");
      writeAtomic(reviewPath, JSON.stringify({ batch, model: plan.model, voice: plan.voice, models, counts,
        ...(shortWordPolicy && { shortWordFeedback: shortWordPolicy.path }), rows }, null, 2) + "\n");
      writeAtomic(resolve(output, "index.html"), reviewPage(batch, rows, models));
      console.log(JSON.stringify({ batch, clips: clips.size, acoustic: acoustic.size, counts, output }));
      if (writtenFatal || omniFatal) {
        console.error(`百炼认证或配额异常，已保存本轮结果。${writtenFatal ?? omniFatal}`);
        process.exitCode = 1;
        return;
      }
    }
    if (process.exitCode || !watchCount || clips.size >= watchCount && (!listenOmni || countsAcoustic(clips, acoustic) >= watchCount)) return;
    if (Date.now() - lastProgressAt > 360_000) throw new Error("六分钟没有收到新音频或听写，已保留现有结果供重跑。");
    await pause(3_000);
  }
}

function countsAcoustic(clips, acoustic) {
  return [...clips.values()].filter(({ sha256 }) => acoustic.has(sha256)).length;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
