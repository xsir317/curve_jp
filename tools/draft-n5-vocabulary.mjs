import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const plainKana = /^[ぁ-ゖー][ぁ-ゖー、。！？!?・…\s]*$/u;
const wordKinds = ["名词", "代词", "动词・五段", "动词・一段", "动词・サ变", "动词・カ变", "い形容词", "な形容词", "副词", "连体词", "接续词", "感叹词", "惯用表达", "数字・量词", "助词・后缀", "其他"];
const variantGroups = new Map([
  ["何", "なに"], ["毎月", "まいつき"], ["毎年", "まいとし"], ["昨夜", "ゆうべ"], ["私", "わたし"],
]);
const spellingAliases = new Map([["ご飯", ["御飯"]]]);
const hints = {
  "あびる": "用シャワーをあびる，动词保持源词形假名写法。",
  "あまり": "程度副词，配否定。",
  "一日/いちにち": "指一天的时长，一日写作一日并标いちにち。",
  "一日/ついたち": "指当月第一日（不是一天的时长）。",
  "一月/ひとつき": "一个月的时长。",
  "一月/いちがつ": "一月份。",
  "何/なに": "用「何を」或「何が」，这里读なに。",
  "何/なん": "用「何ですか」，这里读なん。",
  "私/わたくし": "郑重自称，用自然正式自我介绍。",
  "毎月/まいつき": "用每月一次的生活场景。",
  "毎月/まいげつ": "给日常每月重复行为，明确该条读まいげつ。",
  "毎年/まいとし": "用每年重复行为，明确读まいとし。",
  "毎年/まいねん": "用每年重复行为，明确读まいねん。",
  "昨夜/さくや": "稍书面或正式的昨晚，读さくや。",
  "昨夜/ゆうべ": "日常口语的昨晚，读ゆうべ。",
  "はし": "指餐具筷子（可写箸），桥另有「橋」条目。",
  "方": "名词かた，表示人时敬称；若源读法是ほう，则给比较或方位用法。",
  "切る": "五段及物动词（剪、切），与一段动词着る区分。",
  "閉める": "关门或关窗，和締める不同。",
  "締める": "系紧（腰带或领带），和閉める不同。",
  "着る": "一段动词，穿上衣。",
  "降りる": "从车上下来的下车义。",
  "降る": "雨雪下落，要用ふる读法。",
  "要る": "需要，五段动词且需要的事物通常用が。",
  "いる": "有生命者存在，教学字形为いる。",
  "いかが": "礼貌询问意见或发出提议。",
  "結構": "先教「いいえ、結構です」婉拒，避免与同词的肯定意义混用。",
  "得意": "说自己擅长或擅长某事，不等同于中文的得意。",
  "時計": "根据语境指钟或表，例句专讲一个。",
  "万": "表示一万这个数（いちまん）时需有一，句中使用本字加易懂数字。",
};

const prompt = `你在为中文母语者写初级日语教学稿。只按给定的词形与指定读音写，不可改掉目标词。每行一个独立词的一个常用义项，不合并输入行。
返回 JSON 对象 {"rows":[{"key":"001","pos":"名词","meaning":"中文单一义项","usage":"一句简体中文用法或搭配","text":"自然、短、原创的日文整句。","reading":"只写整句实际预期的平假名注音，用ー保留片假名长音。","zh":"对应的自然简体中文译文。"}]}。
pos 只能取 ${wordKinds.join("、")}。例句尽量用日常语境、基础词和语法，优先短句，有必要时两句应答，生词用常见搭配体现。例句须使用目标词，允许在日文和注音里作自然活用。原文维持源词形拼法，禁止把目标写成别的汉字、阿拉伯数字或同音词；例如目标「五日」请写「五日」，注音按要求写「いつか」。如是对话也务必填整句注音、不夹任何汉字、数字、片假名或罗马字；助词按标准书写 は/へ/を。只许发音使用给定读音或其自然活用，不可换成同字其他读音。金额/日历/时间必须核查完整读音和翻译。注意同音动词、自动词及他动词，中文不要声称不存在的搭配限制。用法说明不要重复翻译或编造语法规则。不要提供假名以外的额外注音、脚注、拼音、语法标签。输入含 optional hint 时按其语义写。`;

const digest = (value) => createHash("sha256").update(value).digest("hex");
const hiragana = (value) => value.normalize("NFKC").replace(/[ァ-ヶ]/gu, (char) => String.fromCodePoint(char.codePointAt(0) - 0x60));
const keyFor = (form, reading) => `${form}\t${hiragana(reading)}`;
const load = (path) => JSON.parse(readFileSync(path, "utf8"));
const unique = (values) => [...new Set(values)];

const editorialExamples = new Map([
  [keyFor("一昨年", "おととし"), { pos: "名词", meaning: "前年（今年往前两年）", usage: "「一昨年」通常可以直接放在动词前表示时间，后面不用加「に」。", text: "一昨年、日本へ行きました。", reading: "おととし、にほんへいきました。", zh: "前年我去了日本。" }],
  [keyFor("女の子", "おんなのこ"), { pos: "名词", meaning: "女孩", usage: "通常指较小的女孩。表示和某人一起玩时，可以说「人と遊ぶ」。", text: "公園で女の子と遊びます。", reading: "こうえんでおんなのことあそびます。", zh: "跟一个女孩在公园玩。" }],
  [keyFor("中", "なか"), { pos: "名词", meaning: "里面；内部", usage: "「場所の中に」表示在某个地方或容器里面。", text: "箱の中に本があります。", reading: "はこのなかにほんがあります。", zh: "箱子里有一本书。" }],
  [keyFor("九", "きゅう"), { pos: "数字・量词", meaning: "九", usage: "「九人」读きゅうにん，钟点的「九時」则读くじ。", text: "子供が九人います。", reading: "こどもがきゅうにんいます。", zh: "有九个孩子。" }],
  [keyFor("三", "さん"), { pos: "数字・量词", meaning: "三", usage: "接量词「本」时，「三本」读さんぼん。", text: "鉛筆が三本あります。", reading: "えんぴつがさんぼんあります。", zh: "有三支铅笔。" }],
  [keyFor("四", "し"), { pos: "数字・量词", meaning: "四", usage: "「四月」读しがつ；单独数数时也常读よん，钟点「四時」读よじ。", text: "四月に日本へ行きます。", reading: "しがつににほんへいきます。", zh: "我四月去日本。" }],
  [keyFor("切る", "きる"), { pos: "动词・五段", meaning: "切；剪", usage: "用「道具で物を切る」表示用某种工具切开或剪开东西。", text: "紙をハサミで切ります。", reading: "かみをはさみできります。", zh: "用剪刀剪纸。" }],
  [keyFor("仕事", "しごと"), { pos: "名词", meaning: "工作", usage: "可指职业，也可指具体的工作任务。「仕事が忙しい」指工作忙。", text: "今日は仕事が忙しいです。", reading: "きょうはしごとがいそがしいです。", zh: "今天工作很忙。" }],
  [keyFor("白", "しろ"), { pos: "名词", meaning: "白色", usage: "名词「白」用来指白色，形容词「白い」可直接修饰名词。", text: "好きな色は白です。", reading: "すきないろはしろです。", zh: "我喜欢的颜色是白色。" }],
  [keyFor("鳥", "とり"), { pos: "名词", meaning: "鸟", usage: "用「鳥が鳴く」表示鸟叫。", text: "鳥が鳴いています。", reading: "とりがないています。", zh: "鸟正在叫。" }],
  [keyFor("古い", "ふるい"), { pos: "い形容词", meaning: "旧的；历史久的", usage: "可形容物品或建筑，通常不用来形容人的年龄。", text: "この町には古い寺があります。", reading: "このまちにはふるいてらがあります。", zh: "这个镇上有一座历史悠久的寺院。" }],
  [keyFor("もっと", "もっと"), { pos: "副词", meaning: "更加；再多一点", usage: "可以放在动词或形容词前，表示程度或数量进一步增加。", text: "もっと食べたいです。", reading: "もっとたべたいです。", zh: "我还想再多吃一点。" }],
  [keyFor("八", "はち"), { pos: "数字・量词", meaning: "八", usage: "「八時」读はちじ，「八つ」则读やっつ。", text: "八時に学校へ行きます。", reading: "はちじにがっこうへいきます。", zh: "我八点去学校。" }],
  [keyFor("十日", "とおか"), { pos: "数字・量词", meaning: "十号；十天", usage: "可表示每月十号，也可表示十天。本句说的是日期。", text: "今日は十日です。", reading: "きょうはとおかです。", zh: "今天是十号。" }],
  [keyFor("三日", "みっか"), { pos: "数字・量词", meaning: "三号；三天", usage: "日期和天数都可用「三日」。本句的「三日後」表示三天后。", text: "三日後に会いましょう。", reading: "みっかごにあいましょう。", zh: "我们三天后见吧。" }],
]);

export function batches(values, size) {
  if (!Number.isInteger(size) || size < 1) throw new Error("每批条数须为正整数。");
  return Array.from({ length: Math.ceil(values.length / size) }, (_unused, index) => values.slice(index * size, (index + 1) * size));
}

export function validateDraft(entries, result) {
  if (!Array.isArray(result?.rows)) throw new Error("模型没有返回 rows 数组。");
  return entries.map(({ key, form }) => {
    const [row, duplicate] = result.rows.filter((draft) => /^\d{1,3}$/u.test(String(draft?.key)) && String(draft.key).padStart(3, "0") === key);
    const text = row?.text?.trim?.();
    const reading = row?.reading?.trim?.();
    const pos = row?.pos === "代名词" || row?.pos === "代名詞" ? "代词" : row?.pos;
    const stem = typeof pos === "string" && pos.startsWith("动词")
      ? (form === "する" || form === "来る" ? form.slice(0, 1) : form.slice(0, /する$/u.test(form) ? -2 : -1))
      : form.endsWith("い") && pos === "い形容词" && form.length > 1 ? form.slice(0, -1) : form;
    if (!row || duplicate) throw new Error(`缺少唯一输入编号 ${key} ${form}。`);
    if (!wordKinds.includes(pos)) throw new Error(`词性未识别 ${key} ${form}。`);
    if (![row.meaning, row.usage, text, reading, row.zh].every((value) => typeof value === "string" && value.trim())) throw new Error(`释义、用法或例句不完整 ${key} ${form}。`);
    if (!plainKana.test(reading) || !/[。！？!?]$/u.test(text) || !/[。！？!?]$/u.test(reading)) throw new Error(`例句需要纯假名注音和句末标点 ${key} ${form}。`);
    if (!text.includes(form) && (!stem || !text.includes(stem))) throw new Error(`例句缺少目标词 ${key} ${form}。`);
    return { key, pos, meaning: row.meaning.trim(), usage: row.usage.trim(), text, reading, zh: row.zh.trim() };
  });
}

function modelEntries() {
  const skeleton = load("content/n5-vocabulary-skeleton.json");
  const known = load("content/n5-words.json");
  const sentences = ["n5-word-materials", "n5-grammar-materials", "starter-materials"].flatMap((name) => load(`content/${name}.json`));
  const explanations = new Map(load("content/n5-word-explanations.json").map((row) => [row.id, row]));
  const audio = new Map(load("content/audio/n5/vocabulary.json").map((row) => [keyFor(row.form, row.reading), row.audio]));
  const existing = new Map();
  for (const item of known) {
    const key = keyFor(item.form, item.reading);
    existing.set(key, [...(existing.get(key) ?? []), item]);
  }
  const groups = [];
  let seq = 0;
  for (const entry of [...skeleton, { form: "日本語", readings: ["にほんご"], supplemental: true }, { form: "一日", readings: ["ついたち"], supplemental: true }]) {
    const entries = entry.readings.map((raw) => {
      const reading = hiragana(raw);
      return { key: String(++seq).padStart(3, "0"), form: entry.form, reading, raw, supplemental: entry.supplemental,
        hint: hints[`${entry.form}/${reading}`] ?? hints[entry.form], audio: audio.get(keyFor(entry.form, reading)) };
    });
    if (variantGroups.has(entry.form)) groups.push(entries.sort((a, b) => Number(b.reading === variantGroups.get(entry.form)) - Number(a.reading === variantGroups.get(entry.form))));
    else groups.push(...entries.map((item) => [item]));
  }
  const edit = (entry) => (existing.get(keyFor(entry.form, entry.reading)) ?? []).map((item) => {
    const explanation = explanations.get(item.explanation_id);
    const preferred = explanation?.examples?.map((id) => sentences.find((sentence) => sentence.id === id)) ?? [];
    const matches = [...preferred.filter(Boolean), ...sentences.filter((sentence) => sentence.items.includes(item.id))];
    const examples = [...new Map(matches.map(({ id, text, reading, zh }) => [id, { id, text, reading: hiragana(reading), zh, reuse: true }])).values()].slice(0, 2);
    return { id: item.id, meaning: item.sense, pos: "已收录词汇", usage: explanation?.body ?? item.sense, explanationId: item.explanation_id, examples };
  });
  const queue = groups.flatMap((group) => group.filter((entry) => {
    const knownRows = edit(entry);
    return !knownRows.length || knownRows.some(({ examples }) => !examples.length);
  }));
  return { groups, queue, edit };
}

async function request(entries) {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  const model = process.env.DEEPSEEK_MODEL || "deepseek-flash";
  if (!apiKey) throw new Error("缺少 DEEPSEEK_API_KEY。");
  for (let attempt = 0; ; attempt++) {
    const user = entries.map(({ key, form, reading, hint }) => ({ key, form, reading, hint }));
    let response;
    try {
      response = await fetch("https://api.deepseek.com/chat/completions", {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(140_000),
        headers: { "content-type": "application/json", Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ model, thinking: { type: "disabled" }, max_tokens: 8_192,
          response_format: { type: "json_object" }, messages: [{ role: "system", content: prompt }, { role: "user", content: JSON.stringify(user) }] }),
      });
    } catch (error) {
      if (attempt >= 2) throw new Error(`DeepSeek 请求失败 (${error.cause?.code ?? error.name})。`);
    }
    if (response?.ok) {
      const result = await response.json();
      const choice = result.choices?.[0];
      const content = choice?.message?.content;
      if (choice?.finish_reason !== "stop" || typeof content !== "string" || !content.trim()) {
        throw new SyntaxError(`DeepSeek 未返回完整稿 (${choice?.finish_reason ?? "unknown"})。`);
      }
      return JSON.parse(content);
    }
    if (response && ![429, 500, 502, 503, 504].includes(response.status)) throw new Error(`DeepSeek HTTP ${response.status}。`);
    if (attempt >= 2) throw new Error(`DeepSeek HTTP ${response?.status ?? "连接失败"}。`);
    await new Promise((done) => setTimeout(done, 1_500 * (attempt + 1)));
  }
}

function writeJson(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(temporary, path);
}

async function draft(entries, cache, offline) {
  if (!entries.length) return [];
  const fingerprint = digest(JSON.stringify([process.env.DEEPSEEK_MODEL || "deepseek-flash", prompt, entries]));
  const path = join(cache, `${fingerprint}.json`);
  const manual = new Map(entries.flatMap(({ key, form, reading }) => {
    const example = editorialExamples.get(keyFor(form, reading));
    return example ? [[key, { key, ...example }]] : [];
  }));
  try {
    const rows = load(path).map((row) => manual.get(row.key) ?? row);
    return validateDraft(entries, { rows });
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  if (offline) throw new Error(`缺少缓存 ${entries[0].key}–${entries.at(-1).key}。`);
  let raw;
  const pending = entries.filter(({ key }) => !manual.has(key));
  if (pending.length) {
    try {
      raw = await request(pending);
    } catch (error) {
      if (!(error instanceof SyntaxError) || pending.length === 1) throw error;
    }
  }
  const good = new Map(manual);
  const failed = [];
  for (const entry of pending) {
    try {
      good.set(entry.key, validateDraft([entry], raw)[0]);
    } catch {
      failed.push(entry);
    }
  }
  if (failed.length === 1 && entries.length === 1) {
    const [row] = validateDraft(entries, await request(entries));
    good.set(row.key, row);
  } else if (failed.length) {
    for (const group of batches(failed, Math.max(1, Math.ceil(failed.length / 2)))) {
      for (const row of await draft(group, cache, false)) good.set(row.key, row);
    }
  }
  const rows = entries.map(({ key }) => good.get(key));
  writeJson(path, rows);
  return rows;
}

function completeItems(groups, authored, generated) {
  const byKey = new Map(generated.map((row) => [row.key, row]));
  const next = new Map();
  const materials = (entry) => {
    const row = byKey.get(entry.key);
    return row ? [{ id: `s.n5.full.w.${entry.key}`, text: row.text, reading: row.reading, zh: row.zh }] : [];
  };
  return groups.flatMap((group) => {
    const [primary, ...variants] = group;
    const sources = group.filter((entry) => !entry.supplemental).map((entry) => ({ form: entry.form, reading: entry.raw }));
    const existing = authored(primary);
    const number = next.get(primary.form) ?? 1;
    const draft = byKey.get(primary.key);
    const rows = existing.length ? existing : [{ id: `w.${primary.form}.${number}`, meaning: draft?.meaning,
      pos: draft?.pos, usage: draft?.usage, examples: materials(primary) }];
    next.set(primary.form, number + rows.length);
    return rows.map((row, index) => {
      const extra = index === 0 ? variants.flatMap(materials) : [];
      const extraUsage = variants.length && index === 0 ? variants.map(({ key, reading }) => {
        const variant = byKey.get(key);
        return variant ? `「${reading}」${variant.usage}` : "";
      }).filter(Boolean).join(" ") : "";
      const spellings = [primary.form, ...(spellingAliases.get(primary.form) ?? []), ...(primary.form === "はし" ? ["箸"] : [])];
      const readings = unique(group.map(({ reading }) => reading));
      return { id: row.id, form: primary.form, reading: primary.reading, meaning: row.meaning, usage: row.usage,
        pos: row.pos, answers: unique([...spellings, ...readings]), examples: [...(row.examples.length ? row.examples : materials(primary)), ...extra],
        ...(primary.audio ? { audio: primary.audio } : {}), sources,
        ...(existing.length ? { existing: true, explanationId: row.explanationId } : {}),
        ...(extraUsage ? { notes: extraUsage, variants: variants.map(({ reading, audio }) => ({ reading, ...(audio ? { audio } : {}) })) } : {}),
        ...(primary.supplemental ? { supplemental: true } : {}),
      };
    });
  });
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const pilot = [...args].find((arg) => /^--pilot=\d+$/u.test(arg));
  const offline = args.has("--offline");
  if ([...args].some((arg) => arg !== "--offline" && arg !== pilot)) throw new Error("用法 node --env-file=.env tools/draft-n5-vocabulary.mjs [--pilot=20|--offline]");
  const cache = resolve(".local/n5-full-vocabulary/batches");
  const { groups, queue, edit } = modelEntries();
  const selected = pilot ? queue.slice(0, Number(pilot.slice(8))) : queue;
  const jobs = batches(selected, 20);
  const generated = [];
  let index = 0;
  let complete = 0;
  await Promise.all(Array.from({ length: Math.min(jobs.length, 10) }, async () => {
    while (index < jobs.length) {
      const entries = jobs[index++];
      const rows = await draft(entries, cache, offline);
      generated.push(...rows);
      complete += rows.length;
      console.log(`${complete}/${selected.length} 条新增文稿校验通过`);
    }
  }));
  if (pilot) {
    writeJson(resolve(".local/n5-full-vocabulary/pilot.json"), generated);
    return;
  }
  const items = completeItems(groups, edit, generated);
  if (items.some((item) => !item.meaning || !item.usage || !item.pos || !item.examples.length) ||
      unique(items.map(({ id }) => id)).length !== items.length) throw new Error("词汇复核稿存在缺项或重复知识点 ID。");
  writeJson(resolve(".local/n5-full-vocabulary/vocabulary.json"), { level: "N5", status: "draft", items });
  console.log(`已写入 ${items.length} 个教学义项及 ${items.reduce((sum, item) => sum + item.examples.length, 0)} 条例句引用。`);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
