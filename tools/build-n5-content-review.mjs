import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { audioPlans } from "./build-sentence-audio-review.mjs";

const full = "docs/content-staging/n5/full";
const draftNames = ["vocabulary", "grammar", "kanji", "concepts", "curriculum", "materials"];
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const lines = (values = []) => values.filter(Boolean).join("\n");
const side = (items = []) => items.join("／");
const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const cell = (value) => String(value ?? "").replaceAll("|", "&#124;").replace(/\r?\n/gu, "<br>");
const code = (value) => "\x60" + value + "\x60";

/** @typedef {{id:string,text:string,reading:string,zh:string,spoken?:string}} Clip */
/** @typedef {{id:string,version:string,fields:string[],payload:unknown,audio:Clip[]}} ReviewRow */
/** @typedef {{version:string,status:string,note:string}} ReviewDecision */

export function isKanaReading(text) {
  return typeof text === "string" && /^[ぁ-ゖー、。？！！？!?・…「」\s]+$/u.test(text) && /[ぁ-ゖ]/u.test(text);
}

export function inventoryMissing(catalog, items) {
  const expected = new Set(catalog.flatMap(({ form, readings }) => readings.map((reading) => form + "／" + reading)));
  const actual = new Set(items.flatMap(({ sources }) => sources.map(({ form, reading }) => form + "／" + reading)));
  return { missing: [...expected].filter((key) => !actual.has(key)), unknown: [...actual].filter((key) => !expected.has(key)) };
}

/** @returns {ReviewRow} */
export function reviewRow(id, fields, payload) {
  return { id, fields, payload, version: digest([payload, fields]).slice(0, 16), audio: [] };
}

/** @returns {Map<string, ReviewDecision>} */
export function readReviewDecisions(markdown) {
  const decisions = new Map();
  for (const line of markdown.split(/\r?\n/u)) {
    const match = /^\| \x60([^\x60|]+)\x60 · \x60([a-f0-9]{16})\x60 \|/u.exec(line);
    if (!match) continue;
    const cells = line.slice(1, -1).split(/(?<!\\)\|/u).map((part) => part.trim());
    if (cells.length !== 6 || decisions.has(match[1])) throw new Error("请检查复核表的行格式或重复编号 " + match[1]);
    decisions.set(match[1], { version: match[2], status: cells[4], note: cells[5] });
  }
  return decisions;
}

/** @param {ReviewRow[]} rows */
export function renderReviewTable(title, rows, previous = "") {
  const decisions = readReviewDecisions(previous);
  const body = rows.map(({ id, fields, version }) => {
    const prior = decisions.get(id);
    const unchanged = prior?.version === version;
    const oldNote = prior && (prior.status !== "待复核" || prior.note)
      ? "旧版 " + prior.version + " 的结论：" + prior.status + (prior.note ? "。 " + prior.note : "") : "";
    return [code(id) + " · " + code(version), ...fields.map(cell), unchanged ? prior.status : "待复核", unchanged ? prior.note : oldNote].join(" | ");
  });
  const current = new Set(rows.map(({ id }) => id));
  const dropped = [...decisions].filter(([id, decision]) => !current.has(id) && (decision.status !== "待复核" || decision.note));
  if (dropped.length) throw new Error("表内有已填写的条目移出当前分册，请先保留这些记录：" + side(dropped.map(([id]) => id)));
  return [
    "# " + title,
    "",
    "按编号核对词义、用法、完整注音和可接受答案。请填写「结论」与「复核意见」。确认文本后填「通过」，需要调整时写明改动。文本版本变化后会重新等待复核。",
    "",
    "| 编号 · 版本 | 教学条目 | 原文、假名和中文 | 题目与接受答案 | 结论 | 复核意见 |",
    "| --- | --- | --- | --- | --- | --- |",
    ...body.map((row) => "| " + row + " |"),
    "",
  ].join("\n");
}

/** @param {ReviewRow[]} rows @param {Map<string,ReviewDecision>} decisions */
function requireApprovedRows(rows, decisions) {
  const required = rows.filter(({ id, version }) => {
    const decision = decisions.get(id);
    return decision?.version !== version || decision.status !== "通过";
  });
  if (required.length) {
    throw new Error("还有 " + required.length + " 项当前版本待复核。前几个编号 " + side(required.slice(0, 6).map(({ id }) => id)));
  }
}

/** @param {ReviewRow[]} rows @param {Map<string,ReviewDecision>} decisions @returns {Clip[]} */
export function approvedAudio(rows, decisions) {
  requireApprovedRows(rows, decisions);
  const clips = new Map();
  for (const row of rows) {
    for (const clip of row.audio) {
      if (clips.has(clip.id) && digest(clips.get(clip.id)) !== digest(clip)) throw new Error("音频编号对应多个版本 " + clip.id);
      clips.set(clip.id, clip);
    }
  }
  return [...clips.values()];
}

function fail(id, reason) { throw new Error(id + "：" + reason); }

function exampleText(example) {
  return lines([example.id && "[" + example.id + "]", example.ref && "复用 " + example.ref,
    example.text, example.reading, example.spoken && "实际发音 " + example.spoken, example.zh]);
}

function questionText(question) {
  const answers = question.answers ?? question.accepted;
  return lines([question.prompt, question.options && "选项 " + side(question.options), answers?.length && "接受 " + side(answers)]);
}

function validateQuestion(question, id) {
  const answers = question?.accepted ?? question?.answers;
  if (!question?.prompt?.trim() || !Array.isArray(answers) || !answers.length ||
      answers.some((answer) => typeof answer !== "string" || !answer.trim())) fail(id, "题目或可接受答案为空");
  if (question.options && (new Set(question.options).size !== question.options.length ||
      answers.some((answer) => !question.options.includes(answer)))) fail(id, "选择题答案必须出现在不重复的选项中");
}

function validateExample(example, id) {
  if (!example?.text?.trim() || !example?.zh?.trim() || !isKanaReading(example?.reading) ||
      (example.spoken != null && !isKanaReading(example.spoken))) fail(id, "原文、中文或全句假名不完整");
}

function clipFor(example) {
  const readForAudio = (value) => value.replace(/[「」]/gu, "");
  return { id: example.id, text: example.text, reading: readForAudio(example.reading), zh: example.zh,
    ...(example.spoken ? { spoken: readForAudio(example.spoken) } : {}) };
}

export function missingWordAudio(word) {
  const readings = new Map([[word.reading, word.audio]]);
  for (const { reading, audio } of word.variants ?? []) {
    if (audio || !readings.has(reading)) readings.set(reading, audio);
  }
  return [...readings].filter(([, audio]) => !audio).map(([reading]) => ({
    id: "w.n5.full." + digest(reading === word.reading ? word.id : [word.id, reading]).slice(0, 16),
    text: word.form, reading: reading + "。", zh: word.meaning,
  }));
}

function spokenContent(example) {
  return digest([example.text.normalize("NFKC").trim(), example.reading.normalize("NFKC").trim()]);
}

function readSections({ includeAudio = true } = {}) {
  const raw = Object.fromEntries(draftNames.map((name) => [name, read(resolve(full, name + ".json"))]));
  const words = raw.vocabulary.items;
  const wordCatalog = read("content/n5-vocabulary-skeleton.json");
  const grammarCatalog = read("content/n5-grammar-skeleton.json");
  const grammarSupplements = read(resolve(full, "grammar-supplements.json"));
  const { missing, unknown } = inventoryMissing(wordCatalog, words);
  if (missing.length || unknown.length) fail("词汇覆盖", "未覆盖 " + side(missing) + "，非骨架来源 " + side(unknown));
  const grammarReferences = [...grammarCatalog, ...grammarSupplements];
  const patternById = new Map(grammarReferences.map((row) => [row.id, row]));
  if (patternById.size !== grammarReferences.length) fail("语法覆盖", "参考编号重复");
  const refs = new Set(raw.grammar.flatMap((row) => row.referenceIds));
  const missingGrammar = grammarReferences.filter(({ id }) => !refs.has(id));
  const extraGrammar = [...refs].filter((id) => !patternById.has(id));
  if (missingGrammar.length || extraGrammar.length) fail("语法覆盖", "缺少 " + side(missingGrammar.map(({ id }) => id)) + "，未知来源 " + side(extraGrammar));
  const existingMaterials = ["n5-word-materials", "n5-grammar-materials", "starter-materials"]
    .flatMap((file) => read("content/" + file + ".json"));
  const materialById = new Map(existingMaterials.map((item) => [item.id, item]));
  const recordedMaterials = includeAudio ? new Set(existingMaterials.filter((item) =>
    item.audio && existsSync(resolve("content", item.audio))).map(spokenContent)) : new Set();
  const grammarById = new Map(read("content/n5-grammar.json").map((item) => [item.id, item]));
  const grammarNotes = new Map(read("content/n5-grammar-explanations.json").map((item) => [item.id, item]));
  const wordById = new Map(read("content/n5-words.json").map((item) => [item.id, item]));
  const newWordIds = new Set(words.filter((item) => item.existing).map(({ id }) => id));
  const newGrammarIds = new Set(raw.grammar.filter((item) => item.reuse).map(({ id }) => id));
  for (const id of wordById.keys()) if (!newWordIds.has(id)) fail(id, "现有词汇教学编号遗漏");
  for (const id of grammarById.keys()) if (!newGrammarIds.has(id)) fail(id, "现有语法教学编号遗漏");
  const reusedExample = (id) => materialById.get(id) ?? fail(id, "现有语料编号找不到");
  const sections = [];
  const add = (title, file, kind, rows) => sections.push({ title, file, kind, rows });

  for (let start = 0; start < words.length; start += 80) {
    const part = String(start / 80 + 1).padStart(2, "0");
    add("N5 词汇第 " + part + " 册", "vocabulary-" + part + ".md", "vocabulary", words.slice(start, start + 80).map((item) => {
      if (!item.pos?.trim() || item.pos === "已收录词汇") fail(item.id, "缺少具体词性");
      if (!item.form?.trim() || !isKanaReading(item.reading) || !item.meaning?.trim() || !item.usage?.trim() ||
          !item.examples?.length || !item.answers?.length) fail(item.id, "词形、读音、词义、讲解、例句和答案均须填写");
      if (item.existing && !wordById.has(item.id)) fail(item.id, "复用的词汇编号找不到");
      for (const example of item.examples) {
        validateExample(example, item.id);
        if (example.reuse) {
          const source = reusedExample(example.id);
          if (example.text !== source.text || example.reading !== source.reading) fail(example.id, "复用录音的原文或注音有变动");
        }
      }
      const variants = item.sources.filter(({ form, reading }) => form !== item.form || reading !== item.reading)
        .map(({ form, reading }) => form + "（" + reading + "）");
      const row = reviewRow(item.id, [lines([item.form + "（" + item.reading + "）", item.pos, item.meaning, item.usage,
        variants.length && "骨架异写或读音 " + side(variants), item.notes]),
        lines(item.examples.map(exampleText)), "产出接受 " + side(item.answers)], item);
      if (includeAudio) row.audio = [...missingWordAudio(item), ...item.examples.filter((example) => !example.reuse).map(clipFor)];
      return row;
    }));
  }

  add("N5 语法与作答", "grammar.md", "grammar", raw.grammar.map((item) => {
    const existing = item.reuse ? grammarById.get(item.id) : null;
    const note = item.reuse && grammarNotes.get(item.reuse.explanationId);
    if (item.reuse && (!existing || !note)) fail(item.id, "复用的语法编号或讲解找不到");
    if (!item.reuse && (!item.usage?.trim() || !item.formation?.trim() || !item.example)) fail(item.id, "语法讲解、接续或例句为空");
    if (item.example) validateExample(item.example, item.id);
    validateQuestion(item.exercise, item.id);
    const examples = item.reuse ? item.reuse.exampleIds.map(reusedExample) : [item.example];
    const row = reviewRow(item.id, [lines([item.pattern ?? existing?.pattern, side(item.referenceIds),
      item.track === "recognize" ? "理解" : "理解与产出", item.usage ?? note?.body, item.formation, ...(item.contrasts ?? [])]),
    lines(examples.map(exampleText)), questionText(item.exercise)], { item, note, examples });
    if (includeAudio && item.example) row.audio = [clipFor(item.example)];
    return row;
  }));

  for (let start = 0; start < raw.kanji.length; start += 100) {
    const part = String(start / 100 + 1).padStart(2, "0");
    add("N5 汉字读音第 " + part + " 册", "kanji-" + part + ".md", "kanji", raw.kanji.slice(start, start + 100).map((item) => {
      if (!item.form?.trim() || !isKanaReading(item.reading) || !item.examples?.length ||
          item.examples.some((example) => !example.form?.trim() || !isKanaReading(example.reading))) fail(item.id, "汉字读音缺少有效的词汇语境");
      return reviewRow(item.id, [lines([item.form + "（" + item.reading + "）", item.note]),
        lines(item.examples.map((example) => example.form + "（" + example.reading + "）")),
        "在词内认读 " + item.reading], item);
    }));
  }

  const quantities = read("docs/reviews/n5/starter-quantities-dates/examples.json");
  const otherReferences = new Set(read("content/kana-discrimination.json").map(({ id }) => id));
  const linkedDrafts = new Map();
  const embeddedRows = [
    ...quantities,
    ...raw.materials,
    ...raw.grammar.flatMap(({ example }) => example ? [example] : []),
    ...raw.curriculum.flatMap(({ dialogue, practice }) => [...dialogue, practice]),
    ...raw.concepts.flatMap(({ examples }) => examples.filter(({ ref }) => !ref)),
  ];
  for (const example of embeddedRows) {
    if (!example.id || linkedDrafts.has(example.id) || materialById.has(example.id)) fail(example.id, "草稿语料编号为空或重复");
    linkedDrafts.set(example.id, example);
  }
  for (const { examples } of words) {
    for (const example of examples) {
      const prior = materialById.get(example.id) ?? linkedDrafts.get(example.id);
      if (!example.id || (prior &&
          (prior.text !== example.text || prior.reading !== example.reading || prior.zh !== example.zh))) {
        fail(example.id, "词汇例句编号为空或对应了不同正文");
      }
      if (!prior) linkedDrafts.set(example.id, example);
    }
  }
  const exampleWithLink = (example) => {
    if (!example.ref) return exampleText(example);
    const resolved = materialById.get(example.ref) ?? linkedDrafts.get(example.ref);
    if (resolved) return exampleText(resolved);
    if (otherReferences.has(example.ref)) return "复用辨音 " + example.ref;
    fail(example.ref, "概念的示范编号找不到");
  };

  const wordPairs = new Set(words.flatMap((item) => [item, ...item.sources].map(({ form, reading }) => form + "／" + reading)));
  const coveredIds = new Set([
    ...otherReferences,
    ...[...words, ...raw.grammar, ...raw.kanji, ...raw.concepts, ...read("content/kana.json")].map(({ id }) => id),
  ]);
  const coversKnown = (id) => id.startsWith("grammar:") ? patternById.has(id.slice(8))
    : id.startsWith("word:") ? wordPairs.has(id.slice(5).replace("/", "／")) : coveredIds.has(id);
  add("N5 概念与理解题", "concepts.md", "concept", raw.concepts.map((item) => {
    if (!item.title?.trim() || !item.body?.trim() || !Array.isArray(item.examples)) fail(item.id, "概念缺讲解或示范清单");
    if (!Array.isArray(item.covers) || !item.covers.length || item.covers.some((id) => !coversKnown(id)) ||
        (item.trigger.type === "after_examples" && (!Number.isInteger(item.trigger.min) ||
          item.trigger.min < 1 || item.trigger.min > new Set(item.covers).size))) fail(item.id, "概念范围或前置门槛无效");
    for (const example of item.examples.filter((example) => !example.ref)) validateExample(example, item.id);
    for (const question of item.checks) validateQuestion(question, item.id);
    const row = reviewRow(item.id, [lines([item.title, item.body, "出场 " + item.trigger.stage + " · " + item.trigger.type, side(item.covers)]),
      lines(item.examples.map(exampleWithLink)), lines(item.checks.map(questionText))], item);
    if (includeAudio) row.audio = item.examples.filter((example) => !example.ref).map(clipFor);
    return row;
  }));

  add("N5 起步课续编", "curriculum.md", "starter", raw.curriculum.map((lesson) => {
    if (!lesson.title?.trim() || lesson.dialogue.length < 2 || lesson.dialogue.length > 3 ||
        !lesson.dialogue.some(({ id }) => id === lesson.dictation) ||
        lesson.grammar.some((id) => !patternById.has(id))) fail(lesson.id, "课程名称、听写或句型引用无效");
    for (const target of lesson.targets) {
      if (!isKanaReading(target.reading) || (!target.supplement && !wordPairs.has(target.form + "／" + target.reading))) fail(lesson.id, "目标词形或读音找不到 " + target.form);
    }
    const examples = [...lesson.dialogue, lesson.practice];
    for (const example of examples) {
      validateExample(example, lesson.id);
      if (example.ref) {
        const source = materialById.get(example.ref) ?? linkedDrafts.get(example.ref);
        if (!source || source.text !== example.text || source.reading !== example.reading) fail(example.id, "复用原文或注音与源语料不一致");
      }
    }
    validateQuestion(lesson.practice, lesson.id);
    const row = reviewRow(lesson.id, [lines([lesson.title, lesson.track === "starter-extension" ? "选修延伸" : "起步",
      side(lesson.targets.map(({ form, reading, supplement }) => form + "（" + reading + "）" + (supplement ? " 补充" : ""))),
      side(lesson.grammar.map((id) => patternById.get(id).pattern)), ...(lesson.notes ?? [])]),
    lines(examples.map(exampleText)), lines(["听写 " + lesson.dictation, questionText(lesson.practice)])], lesson);
    if (includeAudio) row.audio = examples.filter(({ ref }) => !ref).map(clipFor);
    return row;
  }));

  add("N5 综合听读与产出", "materials.md", "material", raw.materials.map((item) => {
    validateExample(item, item.id);
    const questions = [...item.checks, item.production];
    for (const question of questions) validateQuestion(question, item.id);
    const row = reviewRow(item.id, [lines([item.title, side(item.focus)]), exampleText(item), lines(questions.map(questionText))], item);
    if (includeAudio) row.audio = [clipFor(item)];
    return row;
  }));

  add("N5 数量、日期与时间", "quantities-dates.md", "quantity", quantities.map((item) => {
    validateExample(item, item.id);
    const row = reviewRow(item.id, ["量词、日期与钟点", exampleText(item), "具体理解题与读音辨析见此批原复核表。"], item);
    if (includeAudio) row.audio = [clipFor(item)];
    return row;
  }));

  const all = sections.flatMap((section) => section.rows);
  const ids = new Set();
  const clipIds = new Map();
  const reusedClips = new Set();
  for (const row of all) {
    if (!row.id || ids.has(row.id)) fail(row.id, "复核编号为空或重复");
    ids.add(row.id);
    if (!includeAudio) continue;
    row.audio = row.audio.filter((clip) => {
      if (!recordedMaterials.has(spokenContent(clip))) return true;
      reusedClips.add(clip.id);
      return false;
    });
    for (const clip of row.audio) {
      if (!/^[a-z0-9][a-z0-9.-]*$/u.test(clip.id) || (clipIds.has(clip.id) && digest(clipIds.get(clip.id)) !== digest(clip))) {
        fail(clip.id, "音频编号无效，或指向不一致的语料");
      }
      clipIds.set(clip.id, clip);
    }
  }
  const uniqueSpeechInputs = clipIds.size ? new Set(audioPlans([...clipIds.values()]).map(({ audio }) => audio)).size : 0;
  return { sections, statistics: { vocabularyForms: wordCatalog.length,
    vocabularyPairs: wordCatalog.reduce((count, word) => count + word.readings.length, 0),
    words: words.length, grammarReferences: refs.size, grammar: raw.grammar.length,
    kanji: raw.kanji.length, concepts: raw.concepts.length, lessons: raw.curriculum.length, materials: raw.materials.length,
    quantities: quantities.length, reviewRows: all.length, reusedSentenceAudio: reusedClips.size,
    plannedAudioIds: clipIds.size, uniqueSpeechInputs } };
}

function prepareReviewFiles(sections) {
  const directory = resolve(full, "documents");
  const files = [];
  const decisions = new Map();
  for (const { title, file, rows } of sections) {
    const path = resolve(directory, file);
    const previous = existsSync(path) ? readFileSync(path, "utf8").replace(/\r\n/gu, "\n") : "";
    const content = renderReviewTable(title, rows, previous);
    for (const [id, decision] of readReviewDecisions(content)) decisions.set(id, decision);
    files.push({ path, previous, content });
  }
  const index = ["# N5 全量内容复核表", "", "| 分册 | 条目数 |", "| --- | ---: |",
    ...sections.map(({ title, rows, file }) => "| [" + title + "](" + file + ") | " + rows.length + " |"), ""].join("\n");
  const indexPath = resolve(directory, "README.md");
  files.push({ path: indexPath, content: index, previous: existsSync(indexPath) ? readFileSync(indexPath, "utf8").replace(/\r\n/gu, "\n") : "" });
  return { directory, decisions, files };
}

function requireCurrentReviewFiles(files) {
  if (files.some(({ previous, content }) => previous !== content)) {
    throw new Error("复核文件不存在或版本已变化。请先重新生成复核表。");
  }
}

export function readApprovedN5TextRows({ includeAudio = false } = {}) {
  const { sections } = readSections({ includeAudio });
  const { decisions, files } = prepareReviewFiles(sections);
  requireCurrentReviewFiles(files);
  requireApprovedRows(sections.flatMap(({ rows }) => rows), decisions);
  return sections.flatMap(({ file, kind, rows }) => rows.map(({ id, version, payload, audio }) => ({
    kind, id,
    source: full + "/documents/" + file,
    reviewVersion: version,
    note: decisions.get(id).note,
    audio,
    content: JSON.parse(JSON.stringify(payload, (key, value) => key === "audio" ? undefined : value)),
  })));
}

function main() {
  const [flag, output, ...extra] = process.argv.slice(2);
  if (extra.length || (flag && flag !== "--check" && flag !== "--audio-plan") || (flag === "--audio-plan" && !output) ||
      (flag !== "--audio-plan" && output)) throw new Error("用法 node tools/build-n5-content-review.mjs [--check | --audio-plan .local/文件.json]");
  const { sections, statistics } = readSections();
  const { directory, decisions, files } = prepareReviewFiles(sections);
  if (!flag) {
    mkdirSync(directory, { recursive: true });
    for (const { path, previous, content } of files) if (content !== previous) writeFileSync(path, content);
  } else requireCurrentReviewFiles(files);
  if (flag === "--audio-plan") {
    const target = resolve(output);
    const allowed = resolve(".local");
    if (!target.startsWith(allowed + (process.platform === "win32" ? "\\" : "/")) || !target.endsWith(".json")) fail(output, "配音清单应放在 .local 下");
    const clips = approvedAudio(sections.flatMap(({ rows }) => rows), decisions);
    writeFileSync(target, JSON.stringify(clips, null, 2) + "\n", { flag: "wx" });
  }
  console.log(JSON.stringify(statistics));
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
