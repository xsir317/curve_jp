import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

const voice = "qwen-audio-3.1-tts-flash-nagi_ja";
const asrModel = "qwen-audio-3.1-asr-flash";
const phoneticModel = "qwen3.8-omni-flash";
const phoneticInstruction = "音声を聞いて、日本語の実際に聞こえた音を先頭から最後までひらがなだけで書いてください。音や単語の誤りを直したり、文脈で補ったりしないでください。助詞も表記でなく、発音がワなら「わ」、エなら「え」、オなら「お」と書いてください。促音や長音を省かないでください。聞き取れない箇所があれば「不明」とだけ返してください。解説は不要です。";
const sampleRate = 24_000;
const ttsPath = "/api/v1/services/audio/tts/SpeechSynthesizer";
const ttsRequestGapMs = 350;
const maxAudioBytes = 5_000_000;
const readingPattern = /^[ぁ-ゖー][ぁ-ゖー、。！？!?・…\s]*$/u;
const sensitivityPattern = /[0-9０-９〇零一二三四五六七八九十百千万億]|図書館|今日|今朝|何時|毎年|毎月/u;

/** @typedef {{id: string, text: string, reading: string, spoken?: string, zh: string}} Example */
/** @typedef {Example & { spoken: string, readingNeedsReview: boolean, audio: string, number: string, sensitive: boolean }} Plan */

/** @param {string} reading */
export function synthesisRequest(reading) {
  return {
    model: "qwen-audio-3.1-tts-flash",
    input: { text: reading, voice, format: "mp3", sample_rate: sampleRate, language_hints: ["ja"], enable_aigc_tag: true },
  };
}

/** @param {Example[]} examples @returns {Plan[]} */
export function audioPlans(examples) {
  if (!Array.isArray(examples) || examples.length === 0) throw new Error("配音批次应包含至少一条例句。");
  const seen = new Set();
  return examples.map((row, index) => {
    const id = row?.id;
    const number = String(index + 1).padStart(3, "0");
    if (typeof id !== "string" || !/^[a-z0-9][a-z0-9.-]*$/u.test(id) || seen.has(id) ||
        typeof row.text !== "string" || !row.text.trim() || typeof row.zh !== "string" || !row.zh.trim() ||
        typeof row.reading !== "string" || !readingPattern.test(row.reading) ||
        (row.spoken !== undefined && (typeof row.spoken !== "string" || !readingPattern.test(row.spoken)))) {
      throw new Error(`素材 #${number}${id ? ` (${id})` : ""} 缺少有效的唯一编号、原文、译文或全句平假名注音。`);
    }
    seen.add(id);
    const version = createHash("sha256").update(JSON.stringify(synthesisRequest(row.reading))).digest("hex");
    return { id, text: row.text, reading: row.reading, spoken: row.spoken ?? row.reading, zh: row.zh, number,
      readingNeedsReview: row.spoken === undefined && /[はへを]/u.test(row.reading),
      audio: `audio/${version}.mp3`, sensitive: sensitivityPattern.test(row.text) };
  });
}

/** @param {Buffer} audio */
export function recognitionRequest(audio) {
  return {
    model: asrModel,
    input: { messages: [{ role: "user", content: [{ type: "input_audio", input_audio: { data: `data:audio/mpeg;base64,${audio.toString("base64")}` } }] }] },
    parameters: { format: "mp3", sample_rate: String(sampleRate), language_hints: ["ja"] },
  };
}

/** @param {Buffer} audio */
export function phoneticRequest(audio) {
  return {
    model: phoneticModel,
    modalities: ["text"], stream: false, reasoning_effort: "none",
    messages: [{ role: "user", content: [
      { type: "input_audio", input_audio: { data: `data:audio/mpeg;base64,${audio.toString("base64")}`, format: "mp3" } },
      { type: "text", text: phoneticInstruction },
    ] }],
  };
}

/** @param {Buffer} audio */
export async function phoneticTranscript(audio, call = dashScope()) {
  const result = await call("/compatible-mode/v1/chat/completions", phoneticRequest(audio));
  const transcript = result.choices?.[0]?.message?.content;
  if (typeof transcript !== "string") throw new Error("听写接口未返回转写。");
  return transcript;
}

const digits = "零一二三四五六七八九";

/** @param {string} value */
function normalizeKana(value) {
  return value.normalize("NFKC").replace(/[\p{P}\s]/gu, "")
    .replace(/[ァ-ヶ]/gu, (char) => String.fromCharCode(char.charCodeAt(0) - 0x60));
}

function normalizeWriting(value) {
  return normalizeKana(value).replace(/(?<!\d)[1-9][0-9]?(?!\d)/gu, (group) => {
      const [first, last] = [...group].map(Number);
      return last === undefined ? digits[first] : `${first === 1 ? "" : digits[first]}十${last ? digits[last] : ""}`;
    });
}

/** @param {Plan} plan @param {string|null} transcript @param {"asr"|"phonetic"} source */
export function checkTranscript(plan, transcript, source = "asr") {
  const recognized = transcript && normalizeKana(transcript);
  const kana = /^[ぁ-ゖー]+$/u.test(recognized ?? "") && !/[\p{Script=Han}\p{Number}]/u.test(transcript ?? "");
  const status = transcript === null ? "unavailable" : !recognized || recognized === "不明" ? "empty" :
    kana && !plan.readingNeedsReview && normalizeKana(plan.spoken) === recognized ? "matches" :
    normalizeKana(plan.reading) === recognized || (source === "phonetic" ? !kana :
      normalizeWriting(plan.text) === normalizeWriting(transcript)) ?
      "unverifiable" : "differs";
  return { priority: plan.sensitive || status !== "matches", status };
}

export function dashScope({ requestGapMs = 0 } = {}) {
  const { DASHSCOPE_API_KEY: key, DASHSCOPE_HOST: host, DASHSCOPE_SPACE_ID: space } = process.env;
  const domain = host || (space && `${space}.cn-beijing.maas.aliyuncs.com`) || "dashscope.aliyuncs.com";
  const api = new URL(domain.includes("://") ? domain : `https://${domain}`);
  if (!key || api.protocol !== "https:" || api.port || api.username || api.password ||
      !/^(?:[a-z0-9-]+\.cn-beijing\.maas\.aliyuncs\.com|dashscope\.aliyuncs\.com)$/u.test(api.hostname)) {
    throw new Error("DashScope 密钥或阿里云服务地址未配置。");
  }
  let nextRequest = 0;
  return async (path, body) => {
    for (let attempt = 0; ; attempt++) {
      const gap = path === ttsPath ? Math.max(ttsRequestGapMs, requestGapMs) : requestGapMs;
      if (gap) {
        const now = performance.now();
        const start = Math.max(nextRequest, now);
        nextRequest = start + gap;
        if (start > now) await new Promise((done) => setTimeout(done, start - now));
      }
      const response = await fetch(new URL(path, api.origin), {
        method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "X-DashScope-SSE": "disable" },
        body: JSON.stringify(body), redirect: "error", signal: AbortSignal.timeout(45_000),
      });
      if (response.ok) return response.json();
      const failure = await response.json().catch(() => ({}));
      if (attempt === 2 || ![429, 500, 502, 503, 504].includes(response.status)) {
        const code = typeof failure.code === "string" && /^[\w.]+$/u.test(failure.code) ? `/${failure.code}` : "";
        throw new Error(`DashScope HTTP ${response.status}${code}`);
      }
      await new Promise((done) => setTimeout(done, 1200 * (attempt + 1)));
    }
  };
}

/** @param {Buffer} clip */
export function looksLikeMp3(clip) {
  const size = clip.subarray(6, 10);
  const tag = clip.subarray(0, 3).toString() === "ID3" && size.length === 4 && size.every((byte) => byte < 128);
  const start = tag ? 10 + size.reduce((offset, byte) => (offset << 7) + byte, 0) : 0;
  return clip.length > start + 128 && clip[start] === 255 && (clip[start + 1] & 224) === 224;
}

async function synthesize(call, reading) {
  const result = await call(ttsPath, synthesisRequest(reading));
  const payload = result.output?.audio;
  if (payload?.data) return Buffer.from(payload.data, "base64");
  if (!payload?.url) throw new Error("合成接口未返回音频。");
  const url = new URL(payload.url);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.port ||
      !/\.(?:aliyuncs\.com|alicdn\.com)$/u.test(url.hostname)) throw new Error("合成接口返回了无效的下载地址。");
  url.protocol = "https:";
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`音频下载 HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

function readIfPresent(path) {
  try {
    return readFileSync(path);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

/** @template Item @param {Item[]} jobs @param {number} concurrency @param {(job: Item) => Promise<void>} work */
export async function runAudioJobs(jobs, concurrency, work) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, async () => {
    while (next < jobs.length) {
      const job = jobs[next++];
      await work(job);
    }
  }));
}

function html(value) {
  const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return String(value).replace(/[&<>"']/gu, (char) => entities[char]);
}

export function acousticTranscripts(report) {
  if (typeof report?.model !== "string" || !report.model || typeof report.revision !== "string" ||
      !report.revision || !Array.isArray(report.rows)) throw new Error("本地语音识别报告缺少模型、版本或转写结果。");
  const transcripts = new Map();
  for (const row of report.rows) {
    const { sha256, transcript } = row ?? {};
    if (typeof sha256 !== "string" || !/^[0-9a-f]{64}$/u.test(sha256) || typeof transcript !== "string" ||
        (transcripts.has(sha256) && transcripts.get(sha256) !== transcript)) {
      throw new Error("本地语音识别报告包含无效或冲突的音频转写。");
    }
    transcripts.set(sha256, transcript);
  }
  return { model: report.model, revision: report.revision, transcripts };
}

function page(rows) {
  const labels = { matches: "假名转写一致", unverifiable: "读音待确认", differs: "转写有差异", empty: "无有效转写", unavailable: "未完成转写" };
  const group = (items) => items.map((row) => `
    <article id="${html(row.id)}"><h3>#${row.number} · ${html(row.id)}</h3>
      <p lang="ja" class="jp">${html(row.text)}</p><p lang="ja">${html(row.reading)}</p><p>${html(row.zh)}</p>
      ${row.spoken !== row.reading ? `<p>听写核对用音 ${html(row.spoken)}</p>` : ""}
      ${row.available ? `<audio controls preload="none" src="${row.audio}"></audio>` : "<p>音频待生成</p>"}
      <p><strong>${labels[row.status]}</strong>${row.sensitive ? " · 数字、时间或易误读词" : ""}</p>
      ${row.phonetic ? `<p>假名听写 <span lang="ja">${html(row.phonetic)}</span></p>` : ""}
      ${row.acousticStatus ? `<p>本地假名识别 · ${labels[row.acousticStatus]} <span lang="ja">${html(row.acoustic ?? "")}</span></p>` : ""}
      ${row.transcript ? `<p>普通转写 <span lang="ja">${html(row.transcript)}</span></p>` : ""}
    </article>`).join("");
  const order = (row) => row.status === "differs" || row.acousticStatus === "differs" ? 0 : row.status !== "matches" ? 1 : 2;
  const priority = rows.filter((row) => row.priority).sort((a, b) => order(a) - order(b));
  const normal = rows.filter((row) => !row.priority);
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>日语音频试听</title><style>body{font:1rem/1.55 system-ui,sans-serif;color:#182b28;background:#faf9f4;max-width:48rem;margin:2rem auto;padding:0 1rem}article{border-block-start:1px solid #d6dcd4;padding:0.6rem 0}p{margin:0.35rem 0}.jp{font-size:1.25rem}audio{width:min(100%,30rem);margin-block:0.4rem}h2,details{margin-block-start:2rem}summary{cursor:pointer;font-weight:600}input{box-sizing:border-box;display:block;width:min(100%,30rem);margin-block:0.35rem;padding:0.5rem;font:inherit}</style></head>
<body><h1>日语音频试听（${rows.length}）</h1><p>优先区汇集转写差异、读音待确认和容易误读的条目。比对使用模型直接输出的假名。含汉字或数字的转写无法确认读音。普通录音可以抽听音调、语速和尾音。</p>
<label for="find-clip">查找编号、素材 ID 或日文</label><input id="find-clip" type="search" placeholder="#015">
<output id="search-count" aria-live="polite"></output>
<section><h2>优先试听（${priority.length}）</h2>${group(priority)}</section>
<details id="other-clips"><summary>其他录音（${normal.length}）</summary>${group(normal)}</details>
<script>
const search = document.querySelector("#find-clip");
const clips = Array.from(document.querySelectorAll("article"));
const others = document.querySelector("#other-clips");
search.addEventListener("input", () => {
  const term = search.value.trim().normalize("NFKC").toLowerCase();
  let shown = 0;
  for (const clip of clips) {
    clip.hidden = !clip.textContent.normalize("NFKC").toLowerCase().includes(term);
    if (!clip.hidden) shown++;
  }
  if (term) others.open = true;
  document.querySelector("#search-count").textContent = term ? "找到 " + shown + " 条" : "";
});
if (location.hash) {
  const clip = document.getElementById(location.hash.slice(1));
  if (clip && others.contains(clip)) { others.open = true; clip.scrollIntoView(); }
}
document.addEventListener("play", (event) => {
  if (event.target instanceof HTMLAudioElement) {
    for (const clip of document.querySelectorAll("audio")) if (clip !== event.target) clip.pause();
  }
}, true);
</script></body></html>\n`;
}

async function main() {
  const [input, directory, ...flags] = process.argv.slice(2);
  if (!input || !directory || flags.some((flag) => !["--synthesize", "--asr", "--phonetic"].includes(flag) &&
      !/^--(?:only|acoustic|jobs)=.+$/u.test(flag))) {
    throw new Error("用法 node --env-file=.env tools/build-sentence-audio-review.mjs INPUT .local/OUTPUT [--synthesize] [--asr] [--phonetic] [--acoustic=report.json] [--only=id,id] [--jobs=1]");
  }
  const concurrency = Number(flags.find((flag) => flag.startsWith("--jobs="))?.slice(7) ?? 1);
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 16) throw new Error("并行数范围为 1 至 16。");
  const output = resolve(directory);
  const subpath = relative(resolve(".local"), output);
  if (!subpath || subpath === ".." || subpath.startsWith(`..${sep}`) || resolve(".local", subpath) !== output) {
    throw new Error("试听产物应写在 .local 的批次目录中。");
  }
  const plans = audioPlans(JSON.parse(readFileSync(input, "utf8")));
  const reportPath = flags.find((flag) => flag.startsWith("--acoustic="))?.slice(11);
  const acousticReport = reportPath ? acousticTranscripts(JSON.parse(readFileSync(reportPath, "utf8"))) : null;
  const subset = flags.find((flag) => flag.startsWith("--only="))?.slice(7).split(",") ?? plans.map(({ id }) => id);
  if (subset.some((id) => !plans.some((plan) => plan.id === id))) throw new Error("指定的素材编号不在批次内。");
  const selected = new Set(subset);
  const tts = flags.includes("--synthesize");
  const asr = flags.includes("--asr");
  const phonetics = flags.includes("--phonetic");
  const call = tts || asr || phonetics ? dashScope() : null;
  mkdirSync(resolve(output, "audio"), { recursive: true });
  mkdirSync(resolve(output, "asr"), { recursive: true });
  const result = new Map();
  let failed = 0;
  const jobs = new Map();
  for (const plan of [...plans].sort((a, b) => Number(selected.has(b.id)) - Number(selected.has(a.id)))) {
    if (!jobs.has(plan.audio)) jobs.set(plan.audio, plan);
  }
  await runAudioJobs([...jobs.values()], concurrency, async (plan) => {
    const target = resolve(output, plan.audio);
    let audio = readIfPresent(target);
    if (audio && !looksLikeMp3(audio)) audio = null;
    let transcript = null;
    let phonetic = null;
    try {
      if (!audio && tts && selected.has(plan.id)) {
        const clip = await synthesize(call, plan.reading);
        if (!looksLikeMp3(clip) || clip.length > maxAudioBytes) throw new Error("合成结果与预期 MP3 格式不一致。");
        writeFileSync(target + ".part", clip);
        renameSync(target + ".part", target);
        audio = clip;
        console.log(`#${plan.number} 已生成`);
      }
      if (audio) {
        const digest = createHash("sha256").update(asrModel).update(audio).digest("hex");
        const cache = resolve(output, "asr", `${digest}.json`);
        const cached = readIfPresent(cache);
        if (cached) transcript = JSON.parse(cached).transcript;
        else if (asr && selected.has(plan.id)) {
          const recognized = await call("/api/v1/services/aigc/multimodal-generation/generation", recognitionRequest(audio));
          if (typeof recognized.output?.text !== "string") throw new Error("识别接口未返回转写。");
          transcript = recognized.output.text;
          writeFileSync(cache, JSON.stringify({ transcript }));
          console.log(`#${plan.number} 已转写`);
        }
      }
    } catch (error) {
      failed++;
      console.error(`#${plan.number} ${error.message}`);
    }
    if (audio) {
      const digest = createHash("sha256").update(JSON.stringify(phoneticRequest(Buffer.alloc(0)))).update(audio).digest("hex");
      const cache = resolve(output, "asr", `${digest}.json`);
      try {
        const cached = readIfPresent(cache);
        if (cached) phonetic = JSON.parse(cached).transcript;
        else if (phonetics && selected.has(plan.id)) {
          phonetic = await phoneticTranscript(audio, call);
          writeFileSync(cache, JSON.stringify({ transcript: phonetic }));
          console.log(`#${plan.number} 已做假名听写`);
        }
      } catch (error) {
        failed++;
        console.error(`#${plan.number} ${error.message}`);
      }
    }
    const acoustic = audio && acousticReport ? acousticReport.transcripts.get(createHash("sha256").update(audio).digest("hex")) ?? null : null;
    result.set(plan.audio, { transcript, phonetic, acoustic, available: Boolean(audio) });
  });
  const rows = plans.map((plan) => {
    const audio = result.get(plan.audio);
    const asrStatus = checkTranscript(plan, audio.transcript).status;
    const acousticStatus = acousticReport ? checkTranscript(plan, audio.acoustic, "phonetic").status : null;
    const direct = audio.phonetic ?? audio.acoustic;
    const sound = direct === null ? checkTranscript(plan, audio.transcript) : checkTranscript(plan, direct, "phonetic");
    return { ...plan, ...audio, asrStatus, acousticStatus, ...sound,
      priority: sound.priority || asrStatus === "differs" || (acousticStatus !== null && acousticStatus !== "matches") };
  });
  const acousticModel = acousticReport && { model: acousticReport.model, revision: acousticReport.revision };
  writeFileSync(resolve(output, "review.json"), JSON.stringify({ voice, asrModel, phoneticModel, acousticModel, rows }, null, 2) + "\n");
  writeFileSync(resolve(output, "index.html"), page(rows));
  console.log(`${rows.filter((row) => row.available).length}/${rows.length} 音频就绪，${rows.filter((row) => row.status === "matches").length} 条假名转写一致，${failed} 项服务异常。`);
  if (failed) process.exitCode = 1;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
