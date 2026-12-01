import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";

const content = new URL("../content/", import.meta.url);
const output = new URL("../.local/audio-review/", import.meta.url);
const groups = { kana: "假名单音", contrast: "辨音", vocabulary: "词汇", example: "例句" };
const entries = new Map();
const lessonRefs = new Map();
const numberPlan = [];
const numberForm = /^[0-9零〇一二三四五六七八九十百千万億兆]+(?:つ|人|日|月|歳|才|年|時|分|秒|回|円|番|本|枚|冊|個|度|階|台|匹|杯|足|着|日間|時間|月間|年間|週間|昨年|昨日)?$/u;
const otherNumberWords = new Set(["ゼロ", "いくつ", "もう一度", "半分"]);

function load(name) {
  return JSON.parse(readFileSync(new URL(name, content), "utf8"));
}

const vocabulary = load("audio/n5/vocabulary.json").map(({ form, reading, audio, items }) => {
  const match = typeof audio === "string" && /^audio\/n5\/([a-z0-9][a-z0-9._-]*)\.mp3$/.exec(audio);
  if (!match) throw new Error("词汇音频地址无效 " + form);
  const [, id] = match;
  if (typeof reading !== "string" || !reading || /[^ぁ-ゖァ-ヺー]/u.test(reading)) {
    throw new Error("词汇缺少有效假名注音 " + id);
  }
  return { items, plan: { id, form, reading, text: reading + "。", audio } };
});
const vocabularyPlan = JSON.stringify(vocabulary.map(({ plan }) => plan), null, 2) + "\n";
if (process.argv[2] === "--vocabulary-plan") {
  writeFileSync(process.stdout.fd, vocabularyPlan);
  process.exit(0);
}

function register({ group, audio, id, text, reading, vocabularyForm, context = [] }) {
  if (!/^audio\/(?:kana|n5)\/[a-z0-9][a-z0-9._-]*\.mp3$/.test(audio)
    || !statSync(new URL(audio, content)).isFile()) {
    throw new Error("试听清单无法读取 " + audio);
  }
  const existing = entries.get(audio);
  if (existing) {
    existing.aliases.push(id);
    existing.context = [...new Set([...existing.context, ...context])];
    return existing;
  }
  const entry = { number: entries.size + 1, group, id, text, reading, audio, context, aliases: [] };
  if (vocabularyForm) entry.vocabularyForm = vocabularyForm;
  entries.set(audio, entry);
  return entry;
}

for (const { id, title, dialogue, targets, dictation, substitution } of load("starter-lessons.json")) {
  for (const source of new Set([...dialogue, ...targets, dictation, substitution])) {
    const label = "起步课 " + id.split(".").at(-1) + " " + title;
    lessonRefs.set(source, [...(lessonRefs.get(source) ?? []), label]);
  }
}

for (const item of load("kana.json")) {
  if (!item.audio) continue;
  const previous = entries.get(item.audio);
  register({ group: "kana", audio: item.audio, id: item.id, text: item.form, reading: item.reading });
  if (previous) previous.text += "／" + item.form;
}

for (const item of load("kana-discrimination.json")) {
  item.options.forEach((option, index) => {
    if (option.audio) register({
      group: "contrast", audio: option.audio, id: item.id + ":" + (index + 1),
      text: option.text, reading: option.kana, vocabularyForm: option.vocabularyForm,
      context: ["辨音组 " + item.options.map(({ text }) => text).join("／")],
    });
  });
}

for (const { plan, items } of vocabulary) {
  const { id, form, reading, audio } = plan;
  const clip = register({
    group: "vocabulary", audio, id, text: form, reading,
    context: [...new Set(items.flatMap(itemId => lessonRefs.get(itemId) ?? []))],
  });
  const normalizedForm = form.normalize("NFKC");
  if (numberForm.test(normalizedForm) || otherNumberWords.has(normalizedForm)) {
    numberPlan.push(plan);
    clip.numberRelated = true;
  }
}

for (const name of ["n5-word-materials.json", "n5-grammar-materials.json", "starter-materials.json"]) {
  for (const item of load(name)) {
    if (!item.audio) continue;
    register({
      group: "example", audio: item.audio, id: item.id, text: item.text, reading: item.reading,
      context: [...(lessonRefs.get(item.id) ?? []), item.zh].filter(Boolean),
    });
  }
}

const revisionIndex = new URL("revisions.json", output);
if (existsSync(revisionIndex)) {
  const revisions = JSON.parse(readFileSync(revisionIndex, "utf8"));
  if (!revisions || typeof revisions !== "object" || Array.isArray(revisions)) {
    throw new Error("试听修订清单必须按素材 ID 指定文件名");
  }
  const byId = new Map([...entries.values()].flatMap(entry => [entry.id, ...entry.aliases].map(id => [id, entry])));
  for (const [id, filename] of Object.entries(revisions)) {
    const entry = byId.get(id);
    if (!entry || typeof filename !== "string" || !/^[a-z0-9][a-z0-9._-]*\.mp3$/.test(filename)) {
      throw new Error("无效的试听修订 " + id);
    }
    const revision = "revisions/" + filename;
    if (!statSync(new URL(revision, output), { throwIfNoEntry: false })?.isFile()) {
      throw new Error("试听修订文件不存在 " + id);
    }
    if (entry.revision && entry.revision !== revision) throw new Error("共用条目有不同试听候选 " + id);
    entry.revision = revision;
  }
}

// Number the physical entries first so merging the list never invalidates feedback already sent.
const words = new Map();
const reviewEntries = [];
for (const { vocabularyForm, ...entry } of entries.values()) {
  if (entry.group === "contrast" || entry.group === "vocabulary") {
    const form = (vocabularyForm ?? entry.text).normalize("NFKC");
    const reading = entry.reading.normalize("NFKC").replace(/[ァ-ヶ]/gu,
      char => String.fromCodePoint(char.codePointAt(0) - 0x60));
    const key = form + "\0" + reading;
    const shared = words.get(key);
    if (shared) {
      const { number, id, group, text, aliases, context, revision, numberRelated } = entry;
      (shared.sharedWith ??= []).push({ number, id, group, text, aliases });
      shared.context = [...new Set([...shared.context, ...context])];
      if (numberRelated) shared.numberRelated = true;
      if (revision) {
        if (shared.revision && shared.revision !== revision) throw new Error("共用条目有不同试听候选 " + id);
        shared.revision = revision;
      }
      continue;
    }
    words.set(key, entry);
  }
  reviewEntries.push(entry);
}
const approvalIndex = new URL("approved.json", output);
const approvedVersions = new Map();
if (existsSync(approvalIndex)) {
  const approvals = JSON.parse(readFileSync(approvalIndex, "utf8"));
  if (!approvals || typeof approvals !== "object" || Array.isArray(approvals)) {
    throw new Error("试听通过清单必须按试听卡素材 ID 指定文件 SHA-256");
  }
  for (const [id, version] of Object.entries(approvals)) {
    if (typeof version !== "string" || !/^[a-f0-9]{64}$/.test(version)) throw new Error("无效的试听通过版本 " + id);
    approvedVersions.set(id, version);
  }
}
for (const entry of reviewEntries) {
  const source = entry.revision ? new URL(entry.revision, output) : new URL(entry.audio, content);
  entry.audioVersion = createHash("sha256").update(readFileSync(source)).digest("hex");
  if (approvedVersions.has(entry.id)) entry.approvedVersion = approvedVersions.get(entry.id);
}
const manifest = { groups, entries: reviewEntries };
const payload = JSON.stringify(manifest).replaceAll("<", "\\u003c");
const page = `<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>录音复核 · Curve</title>
<style>
  :root{color-scheme:light;--ink:#202a26;--muted:#505f57;--line:#dce5dd;--paper:#f5f4ee;--accent:#185542;font:16px/1.55 system-ui,sans-serif}
  *{box-sizing:border-box}
  body{margin:0;background:var(--paper);color:var(--ink)}
  main{max-width:57rem;padding:clamp(1rem,5vw,2.75rem);margin:auto}
  header h1{font-size:clamp(1.9rem,6vw,3rem);margin:0}
  header p{margin:.25rem 0 1.5rem;color:var(--muted)}
  .tools{display:grid;gap:.65rem;margin-bottom:1rem}
  input,button{font:inherit}
  input[type="search"]{border:1px solid #9daea2;background:white;padding:.65rem .8rem;border-radius:.5rem;width:100%;color:var(--ink)}
  button{cursor:pointer;color:var(--accent);background:#edf4ee;border:1px solid #c7d6ca;padding:.38rem .7rem;border-radius:.45rem;white-space:nowrap}
  button[aria-pressed="true"],.play{background:var(--accent);color:white;border-color:var(--accent)}
  :focus-visible{outline:2px solid #a76018;outline-offset:2px}
  #filters{display:flex;gap:.4rem;flex-wrap:wrap}
  .review-options{display:flex;gap:.4rem 1rem;flex-wrap:wrap}
  .review-options label{display:inline-flex;gap:.4rem;align-items:center}
  .review-options input{accent-color:var(--accent)}
  #status{min-height:1.6em;margin:0;color:var(--muted)}
  #storage-notice{margin:0;color:#8a4e1a}
  #clips{display:grid;gap:.5rem}
  .clip{display:grid;grid-template-columns:4rem minmax(0,1fr) auto;gap:.6rem;align-items:center;border:1px solid var(--line);border-radius:.7rem;background:white;padding:.7rem .8rem}
  .clip[hidden]{display:none}
  .num{font-variant-numeric:tabular-nums;font-weight:650;color:var(--accent)}
  .text h2{font:650 1.1rem/1.5 system-ui,sans-serif;margin:0;overflow-wrap:anywhere}
  .text p{margin:.1rem 0;font-size:.9rem;color:var(--muted);overflow-wrap:anywhere}
  .review-label[data-state="pending"]{color:#8a4e1a;font-weight:650}
  .review-label[data-state="approved"]{color:var(--accent)}
  .actions{display:flex;gap:.4rem;flex-wrap:wrap}
  @media(max-width:35rem){
    main{padding:1rem}
    .clip{grid-template-columns:3.35rem minmax(0,1fr)}
    .actions{grid-column:2}
  }
</style>
<main>
  <header>
    <h1>录音复核</h1>
    <p>每段录音有独立编号。反馈时可复制编号和素材 ID。</p>
  </header>
  <div class="tools">
    <input type="search" id="search" aria-label="查找录音" placeholder="查找编号、日文、读音或素材 ID" autocomplete="off">
    <nav id="filters" aria-label="按类别筛选"></nav>
    <div class="review-options">
      <label><input type="checkbox" id="continuous">连续播放当前列表</label>
      <label><input type="checkbox" id="skip-approved">跳过已通过</label>
    </div>
    <p id="status" role="status"></p>
    <p id="storage-notice" role="status" hidden>浏览器无法保存试听进度，本次标记仅在当前页面有效。</p>
  </div>
  <div id="clips"></div>
</main>
<script type="application/json" id="manifest">${payload}</script>
<script>
(() => {
  const manifest = JSON.parse(document.querySelector("#manifest").textContent);
  const list = document.querySelector("#clips");
  const filters = document.querySelector("#filters");
  const search = document.querySelector("#search");
  const continuous = document.querySelector("#continuous");
  const skipApproved = document.querySelector("#skip-approved");
  const status = document.querySelector("#status");
  const storageNotice = document.querySelector("#storage-notice");
  const audio = new Audio();
  const storageKey = "curve-audio-review-approvals-v1:" + location.pathname;
  const votes = new Map();
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) ?? "{}");
    for (const [id, vote] of Object.entries(stored)) {
      if (typeof vote?.approved === "boolean" && /^[a-f0-9]{64}$/.test(vote.version)) {
        votes.set(id, { version: vote.version, approved: vote.approved, reviewRequired: vote.reviewRequired === true });
      }
    }
  } catch {
    storageNotice.hidden = false;
  }
  let group = location.hash === "#revisions" ? "revisions" : "all";
  let active;

  function isApproved(clip) {
    const vote = votes.get(clip.id);
    if (vote?.version === clip.audioVersion) return vote.approved;
    return clip.approvedVersion === clip.audioVersion;
  }

  function needsReview(clip) {
    const vote = votes.get(clip.id);
    return !isApproved(clip) && Boolean(clip.revision
      || (clip.approvedVersion && clip.approvedVersion !== clip.audioVersion)
      || vote?.reviewRequired
      || (vote?.approved && vote.version !== clip.audioVersion));
  }

  function updateApproval(item) {
    const approve = !isApproved(item.clip);
    const reviewRequired = needsReview(item.clip) || votes.get(item.clip.id)?.reviewRequired === true;
    votes.set(item.clip.id, { version: item.clip.audioVersion, approved: approve, reviewRequired });
    try {
      localStorage.setItem(storageKey, JSON.stringify(Object.fromEntries(votes)));
    } catch {
      storageNotice.hidden = false;
    }
    render();
    status.textContent = (approve ? "已标记通过 " : "已撤销通过 ") + item.number + " · " + status.textContent;
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function setPlaying() {
    if (!active) return;
    active.play.textContent = audio.paused ? "播放" : "暂停";
    active.play.setAttribute("aria-label", active.play.textContent + " " + active.number);
  }

  audio.addEventListener("playing", setPlaying);
  audio.addEventListener("pause", setPlaying);

  async function start(item) {
    if (active !== item) {
      audio.pause();
      if (active) {
        active.play.textContent = "播放";
        active.play.setAttribute("aria-label", "播放 " + active.number);
      }
      active = item;
      audio.src = item.clip.revision ?? "../../content/" + item.clip.audio;
    }
    try {
      await audio.play();
    } catch {
      if (active === item) status.textContent = "播放失败 " + item.reference;
    }
  }

  async function copyId(value, reference) {
    try {
      await navigator.clipboard.writeText(value);
      status.textContent = "已复制 " + value;
    } catch {
      const range = document.createRange();
      range.selectNodeContents(reference);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      status.textContent = document.execCommand("copy") ? "已复制 " + value : "编号已选中，可手动复制";
    }
  }

  const fragment = document.createDocumentFragment();
  const displayNumber = number => "#" + String(number).padStart(3, "0");
  const displayReference = entry => displayNumber(entry.number) + " · " + entry.id;
  const rows = manifest.entries.map(clip => {
    const number = displayNumber(clip.number);
    const related = clip.sharedWith ?? [];
    const reference = [clip, ...related].map(displayReference).join(" / ");
    const row = element("article", "clip");
    const title = element("h2", "", clip.text);
    title.lang = "ja";
    const info = element("div", "text");
    const id = element("p", "reference", reference);
    info.append(title, element("p", "reading", clip.reading), id);
    if (related.length) {
      const forms = [...new Set(related.map(entry => entry.text).filter(form => form !== clip.text))];
      const uses = [...new Set([clip, ...related].map(entry => manifest.groups[entry.group]))];
      info.append(element("p", "", [...forms, "同词共用 · " + uses.join("／")].join(" · ")));
    }
    const reviewLabel = element("p", "review-label");
    info.append(reviewLabel);
    if (clip.context.length) info.append(element("p", "", clip.context.join(" · ")));
    const play = element("button", "play", "播放");
    const copy = element("button", "", "复制编号");
    const approval = element("button", "approval");
    play.type = copy.type = approval.type = "button";
    play.setAttribute("aria-label", "播放 " + number);
    copy.setAttribute("aria-label", "复制编号 " + number);
    const item = {
      row, number, play, clip, reference, approval, reviewLabel,
      numbers: [clip, ...related].map(entry => entry.number),
      keywords: [reference, clip.text, clip.reading, clip.audio, ...clip.context, ...clip.aliases,
        ...related.flatMap(entry => [entry.text, ...entry.aliases])].join(" ").normalize("NFKC").toLocaleLowerCase(),
    };
    play.addEventListener("click", () => {
      if (active === item && !audio.paused) {
        audio.pause();
      } else {
        void start(item);
      }
    });
    copy.addEventListener("click", () => copyId(reference, id));
    approval.addEventListener("click", () => updateApproval(item));
    const actions = element("div", "actions");
    actions.append(play, copy, approval);
    row.append(element("div", "num", number), info, actions);
    fragment.append(row);
    return item;
  });
  list.append(fragment);
  audio.addEventListener("ended", () => {
    setPlaying();
    if (!continuous.checked || !active || active.row.hidden) return;
    const next = rows.find(({ row, clip }) => !row.hidden && clip.number > active.clip.number);
    if (next) {
      next.row.scrollIntoView({ block: "nearest" });
      void start(next);
    }
  });

  function inGroup(clip, key) {
    if (key === "all") return true;
    if (key === "revisions") return needsReview(clip);
    if (key === "approved") return isApproved(clip);
    if (key === "numbers") return Boolean(clip.numberRelated);
    if (key === "skip-numbers") return !clip.numberRelated;
    return clip.group === key || clip.sharedWith?.some(entry => entry.group === key);
  }

  function render() {
    const query = search.value.normalize("NFKC").trim().toLocaleLowerCase();
    const number = /^#?(\\d+)$/.exec(query)?.[1];
    const terms = query.split(/\\s+/).filter(Boolean);
    let visible = 0;
    for (const { row, clip, number: label, numbers, keywords, approval, reviewLabel } of rows) {
      const matches = number !== undefined ? numbers.includes(Number(number)) : terms.every(term => keywords.includes(term));
      const approved = isApproved(clip);
      const pending = needsReview(clip);
      reviewLabel.hidden = !approved && !pending;
      if (approved || pending) {
        reviewLabel.textContent = approved ? "已听通过" : "修订待复听";
        reviewLabel.dataset.state = approved ? "approved" : "pending";
      }
      approval.textContent = approved ? "撤销通过" : "标记通过";
      approval.setAttribute("aria-label", approval.textContent + " " + label);
      row.hidden = !inGroup(clip, group) || !matches || (skipApproved.checked && group !== "approved" && approved);
      if (!row.hidden) visible++;
    }
    for (const key of ["revisions", "approved"]) {
      const count = rows.filter(({ clip }) => inGroup(clip, key)).length;
      filterButtons.get(key).textContent = filterLabels[key] + " " + count;
    }
    status.textContent = visible + " 段可见，共 " + rows.length + " 段";
  }

  const filterLabels = { all: "全部", ...manifest.groups };
  if (manifest.entries.some(clip => clip.numberRelated)) {
    filterLabels.numbers = "数字相关";
    filterLabels["skip-numbers"] = "跳过数字";
  }
  filterLabels.revisions = "修订待复听";
  filterLabels.approved = "已听通过";
  const filterButtons = new Map();
  for (const [key, label] of Object.entries(filterLabels)) {
    const count = rows.filter(({ clip }) => inGroup(clip, key)).length;
    const button = element("button", "", label + " " + count);
    button.type = "button";
    button.dataset.group = key;
    filterButtons.set(key, button);
    button.setAttribute("aria-pressed", String(key === group));
    button.addEventListener("click", () => {
      group = key;
      for (const other of filters.children) other.setAttribute("aria-pressed", String(other === button));
      render();
    });
    filters.append(button);
  }
  window.addEventListener("hashchange", () => {
    if (location.hash === "#revisions") filters.querySelector('[data-group="revisions"]')?.click();
  });
  skipApproved.addEventListener("change", render);
  search.addEventListener("input", render);
  render();
})();
</script>
</html>
`;

mkdirSync(output, { recursive: true });
writeFileSync(new URL("manifest.json", output), JSON.stringify(manifest, null, 2) + "\n");
writeFileSync(new URL("vocabulary-plan.json", output), vocabularyPlan);
writeFileSync(new URL("number-plan.json", output), JSON.stringify(numberPlan, null, 2) + "\n");
writeFileSync(new URL("index.html", output), page);
for (const [group, label] of Object.entries(groups)) {
  console.log(label, manifest.entries.filter(entry => entry.group === group || entry.sharedWith?.some(item => item.group === group)).length);
}
console.log("试听页 " + new URL("index.html", output).pathname);
