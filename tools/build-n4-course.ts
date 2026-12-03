import { createHash } from "node:crypto";
import { readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { z } from "zod";
import { readVerifiedRecording } from "../src/content/audio-review-feedback.ts";
import { N4AudioDigest, N4CoursePackage } from "../src/content/n4-course.ts";
import { reviewedContentDigest } from "../src/content/reviewed-content-db.ts";
import { TeachingCardBatchSchema } from "../src/content/teaching-cards.ts";
import { N4CourseSchema, type N4Card, type N4Module, type N4Question } from "../src/domain/n4-study.ts";
import { readN4AudioReferences, tableRows, type N4AudioReference } from "./build-n4-audio-plan.ts";

type Outline = { id: string; title: string; lessons: { id: string; title: string; owners: string[] }[] };
type Sources = { lessons: string; questions: string; vocabulary: string; grammar: string; materials: string; sample: string };

const lessonColumns = ["课次", "标题", "词汇", "语法", "辨析", "场景"];
const ownerPatterns = [/^V\d{3}$/u, /^[a-z][a-z0-9-]*$/u, /^GC0[1-8]$/u, /^N4-M0[1-7]$/u];
const kindLabels = ["词汇", "语法", "辨析", "场景"];
const vocabularyColumns = ["编号", "词形", "读音", "词性", "本次义项", "搭配", "例句", "全句假名", "中文", "结论", "复核意见"];
const grammarColumns = ["编号", "接续与理解", "日语", "全句假名", "中文", "练习及答案", "结论", "复核意见"];
const contrasts = ["完成与遗憾", "間 与 間に", "动作进行中与刚结束", "样态与传闻", "尊敬与被动", "授受的视角", "たばかり 与 たところ", "词义与语境"];
const sharedGrammar = new Map([
  ["toki", ["g.n5.toki"]], ["zutsu", ["g.n5.zutsu"]], ["shika-nai", ["g.n5.shika-nai"]],
  ["ageru-kureru-morau", ["g.n5.giving-ageru", "g.n5.giving-kureru", "g.n5.receiving-morau"]],
]);
const recognition = new Set(["uchi-ni", "zu-ni", "ni-tsuite", "ni-yoru-to"]);
const list = (cell: string, splitter: string) =>
  cell === "" || cell === "—" ? [] : cell.split(splitter).map((entry) => entry.trim());
const cleanNotes = (text: string) => text.replace(/g\.n5\.[a-z0-9-]+(?:、g\.n5\.[a-z0-9-]+)*/gu, "先前学过的用法");

export function readN4CourseOutline(markdown: string): Outline[] {
  const modules: Outline[] = [];
  for (const { cells: [id, title, ...contents], heading, line } of tableRows(markdown, lessonColumns)) {
    const moduleHeading = /^(N4-M0[1-7])\s+(\S.*)$/u.exec(heading);
    if (!moduleHeading) throw new Error(`第 ${line} 行缺少 N4 模块标题。`);
    const [, moduleId, moduleTitle] = moduleHeading;
    let current = modules.at(-1);
    if (current?.id !== moduleId) {
      const expected = `N4-M0${modules.length + 1}`;
      if (moduleId !== expected) throw new Error(`模块顺序应为 ${expected}，得到 ${moduleId}。`);
      modules.push(current = { id: moduleId, title: moduleTitle, lessons: [] });
    }
    const expected = `${moduleId.toLowerCase()}-l${String(current.lessons.length + 1).padStart(2, "0")}`;
    if (id !== expected || !title) throw new Error(`课次应为 ${expected} 且须有标题。`);
    const owners = contents.flatMap((cell, index) => list(cell, ",").map((owner) => {
      if (!ownerPatterns[index].test(owner) || (index === 3 && owner !== moduleId)) {
        throw new Error(`${id} 的${kindLabels[index]}编号不符 ${owner}。`);
      }
      return owner;
    }));
    if (!owners.length) throw new Error(`${id} 缺少课程内容。`);
    current.lessons.push({ id, title, owners });
  }
  if (!modules.length) throw new Error("未读到 N4 编课表。");
  return modules;
}

function buildCards(input: Sources, references: N4AudioReference[]) {
  const byOwner = new Map<string, N4AudioReference[]>();
  for (const reference of references) {
    const items = byOwner.get(reference.rowId) ?? [];
    items.push(reference);
    byOwner.set(reference.rowId, items);
  }
  const cards = new Map<string, N4Card>();
  const add = (owner: string, card: Omit<N4Card, "id" | "examples">, source = owner) => {
    if (cards.has(owner)) throw new Error(`重复的课程素材 ${owner}。`);
    const examples = (byOwner.get(source) ?? []).filter(({ kind }) => kind !== "word")
      .map(({ source, reading, zh, role, id }) => ({ text: source, reading, meaning: zh, role, audio: id }));
    if (!examples.length) throw new Error(`${owner} 缺少已审例句。`);
    cards.set(owner, { ...card, id: `card.n4.${owner.toLowerCase()}`, examples });
  };
  const sample = TeachingCardBatchSchema.parse(JSON.parse(input.sample));
  const sampleCards = new Map(sample.cards.map((card) => [card.id.replace("card.n4.", ""), card]));
  const sampleExplanations = new Map(sample.explanations.map(({ id, body }) => [id, body]));
  const explanations = (owner: string) => {
    const card = sampleCards.get(owner.toLowerCase());
    return card ? sampleExplanations.get(card.explanationId) : undefined;
  };

  for (const { cells: [owner, title, reading, partOfSpeech, meaning, collocation] } of tableRows(input.vocabulary, vocabularyColumns)) {
    const reviewed = sampleCards.get(owner.toLowerCase());
    const target = byOwner.get(owner)?.find(({ kind }) => kind === "word");
    if (!target) throw new Error(`${owner} 缺少已审词头录音。`);
    const pointIds = [reviewed?.pointId ?? `w.n4.${owner.toLowerCase()}`];
    add(owner, { kind: "vocabulary", title, reading, pointIds, audio: target.id,
      explanation: [partOfSpeech, meaning, `搭配 ${collocation}`, explanations(owner)].filter(Boolean).join("\n") });
  }
  for (const { cells: [owner, explanation] } of tableRows(input.grammar, grammarColumns)) {
    const point = sampleCards.get(owner)?.pointId;
    const pointIds = sharedGrammar.get(owner) ?? [point ?? `g.n4.${owner}`];
    add(owner, { kind: "grammar", pointIds, title: cleanNotes(explanation.split("。")[0]),
      explanation: [cleanNotes(explanation), explanations(owner)].filter(Boolean).join("\n") });
  }
  for (const { cells: [owner] } of tableRows(input.grammar, ["编号", "日语", "全句假名", "参考译文与核对点"])) {
    const title = contrasts[Number(owner.slice(-2)) - 1];
    add(owner.slice(3), { kind: "contrast", title, explanation: "结合上下文对照读音、词形和用法。" }, owner);
  }
  for (const [, owner, title] of input.materials.matchAll(/^## (N4-M0[1-7])\s+([^\n\r]+)$/gmu)) {
    add(owner, { kind: "scene", title, explanation: owner === "N4-M02"
      ? "先听通知再作答。工事（こうじ）是施工，閉館（へいかん）是场馆关闭。"
      : "先听录音，然后回答场景题。" });
  }
  return { cards, sample, sampleCards };
}

function readAuthoredQuestions(markdown: string, cards: ReadonlyMap<string, N4Card>, sampleCards: ReturnType<typeof buildCards>["sampleCards"]) {
  const authored = new Map<string, N4Question[]>();
  const seen = new Set<string>();
  for (const { cells: [id, owner, kind, prompt, optionCell, answerCell, feedback] } of
    tableRows(markdown, ["题号", "归属", "类型", "题干", "选项", "答案", "反馈"])) {
    const card = cards.get(owner);
    if (!card || card.kind === "vocabulary" || !/^[a-z][a-z0-9-]+$/u.test(id) || seen.has(id)) {
      throw new Error(`题号或归属不符 ${id} / ${owner}。`);
    }
    seen.add(id);
    const options = list(optionCell, "／");
    const accepted = list(answerCell, "／");
    if (!accepted.length || accepted.includes("") || new Set(accepted).size !== accepted.length ||
        (kind === "choice" && (options.length < 2 || options.includes("") || new Set(options).size !== options.length ||
          !accepted.every((answer) => options.includes(answer)))) ||
        (kind === "text" && options.length) || (kind !== "text" && kind !== "choice")) {
      throw new Error(`${id} 的选项或答案不符。`);
    }
    const practice = sampleCards.get(owner)?.practice[0];
    const primaryPoint = card.pointIds?.length === 1 ? card.pointIds[0] : `g.n4.${owner.toLowerCase()}`;
    const item = practice?.requirementId ?? primaryPoint;
    const dimension = practice?.dimension ?? (kind === "text" ? "产出" : "理解");
    const weak = card.kind === "scene" || card.kind === "contrast" || recognition.has(owner);
    const previous = authored.get(owner) ?? [];
    const question: N4Question = { id, cardId: card.id, kind, prompt, accepted, feedback, item, dimension };
    if (kind === "choice") question.options = options;
    if (weak) question.evidence = "weak";
    if (card.kind === "scene" && kind === "choice") {
      question.audioClips = card.examples.flatMap(({ role, audio }) => audio ? [{ role, audio }] : []);
    }
    previous.push(question);
    authored.set(owner, previous);
  }
  return authored;
}

function buildWordQuestions(owner: string, card: N4Card, { sample, sampleCards }: ReturnType<typeof buildCards>): N4Question[] {
  const reviewed = sampleCards.get(owner.toLowerCase());
  const point = card.pointIds![0];
  const sampleQuestions = (reviewed?.practice ?? []).flatMap(({ dimension, exerciseIds, requirementId }) =>
    exerciseIds.map((id): N4Question => {
      const exercise = sample.exercises.find((row) => row.id === id);
      if (!exercise) throw new Error(`样卡题目不存在 ${id}。`);
      return { ...exercise, feedback: exercise.feedback ?? "请结合用法核对读音。", cardId: card.id,
        kind: exercise.options ? "choice" : "reading", item: requirementId ?? point, dimension };
    }));
  const item = reviewed?.practice.find(({ dimension }) => dimension === "读音")?.requirementId ?? point;
  return [...sampleQuestions, { id: `n4-${owner.toLowerCase()}-listen`, cardId: card.id, kind: "reading",
    prompt: "听录音，输入这个词的假名或罗马字。", accepted: [card.reading!], feedback: "请对照读音再听一遍。",
    item, dimension: "听辨", audio: card.audio }];
}

export function compileN4Course(input: Sources) {
  const references = readN4AudioReferences(input);
  const source = buildCards(input, references);
  const outline = readN4CourseOutline(input.lessons);
  if (outline.length !== 7) throw new Error("N4 本批须包含七个模块。");
  const authored = readAuthoredQuestions(input.questions, source.cards, source.sampleCards);
  const used = new Set<string>();
  const questionIds = new Set<string>();
  const modules: N4Module[] = outline.map(({ id, title, lessons }) => ({
    id, title, lessons: lessons.map(({ id: lessonId, title, owners }) => {
      const cards = owners.map((owner) => {
        const card = source.cards.get(owner);
        if (!card || used.has(owner)) throw new Error(`${lessonId} 的 ${owner} 缺失或重复。`);
        used.add(owner);
        return card;
      });
      const questions = owners.flatMap((owner, index) => {
        const card = cards[index];
        if (card.kind === "vocabulary") return buildWordQuestions(owner, card, source);
        const linked = authored.get(owner);
        if (!linked?.length || (card.kind === "scene" && linked.length !== 2)) {
          throw new Error(`${owner} 缺少本课判分键或场景题数不符。`);
        }
        authored.delete(owner);
        return linked;
      });
      for (const question of questions) {
        if (questionIds.has(question.id)) throw new Error(`课程题号重复 ${question.id}。`);
        questionIds.add(question.id);
      }
      return { id: lessonId, title, cards, questions };
    }),
  }));
  const missing = [...source.cards.keys()].filter((owner) => !used.has(owner));
  if (missing.length || authored.size) throw new Error(`尚未入课的素材或练习 ${[...new Set([...missing, ...authored.keys()])].join("、")}。`);
  return { ...N4CourseSchema.parse({ version: reviewedContentDigest(modules), modules }), references };
}

const Batch = z.object({ id: z.string().min(1), version: N4AudioDigest, records: z.number().int().positive() });
const Media = z.object({
  format: z.literal(1), purpose: z.literal("reviewed-media-staging"), level: z.literal("N4"),
  database: z.object({ file: z.literal("n4-reviewed-media.sqlite"), sha256: N4AudioDigest }),
  referenceBatch: Batch, audioBatch: Batch, recordings: z.number().int().positive(),
});
const Recording = z.object({
  asset: z.object({ text: z.string(), reading: z.string() }),
  recording: z.object({ path: z.string(), sha256: N4AudioDigest }),
  targets: z.array(z.object({ kind: z.literal("audio-reference"), id: z.string(), version: N4AudioDigest })).min(1),
  review: z.object({ status: z.literal("approved") }),
});

export function readN4StudyAudio(folder: string, references: N4AudioReference[]): Record<string, string> {
  const root = realpathSync(folder);
  const manifest = Media.parse(JSON.parse(readFileSync(join(root, "manifest.json"), "utf8")));
  const file = join(root, manifest.database.file);
  if (createHash("sha256").update(readFileSync(file)).digest("hex") !== manifest.database.sha256) {
    throw new Error("N4 审定录音 SQLite 的 SHA-256 不符。");
  }
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const query = db.prepare(`SELECT id, version, payload FROM reviewed_content_records
      WHERE batch_id = ? AND batch_version = ? AND kind = ? ORDER BY id`);
    const rows = (batch: z.infer<typeof Batch>, kind: string) => {
      const result = z.array(z.object({ id: z.string(), version: N4AudioDigest, payload: z.string() }))
        .parse(query.all(batch.id, batch.version, kind));
      if (result.length !== batch.records) throw new Error(`N4 审定录音包缺少 ${kind} 记录。`);
      return result;
    };
    const archived = new Map(rows(manifest.referenceBatch, "audio-reference").map(({ id, version, payload }) =>
      [id, { version, content: JSON.parse(payload).content }]));
    const required = new Map(references.map((reference) => [reference.id, reference]));
    const verified = new Set<string>();
    const result = new Map<string, string>();
    for (const { id, payload } of rows(manifest.audioBatch, "audio")) {
      const { asset, recording, targets } = Recording.parse(JSON.parse(payload));
      if (recording.path !== `audio/${recording.sha256}.mp3`) throw new Error(`录音路径与摘要不符 ${id}。`);
      if (!verified.has(recording.sha256)) {
        if (!readVerifiedRecording(root, recording.path, recording.sha256)) throw new Error(`缺少录音 ${id}。`);
        verified.add(recording.sha256);
      }
      for (const target of targets) {
        const current = required.get(target.id);
        const previous = archived.get(target.id);
        if (!current || previous?.version !== target.version || result.has(target.id) ||
            current.source !== asset.text || current.reading !== asset.reading ||
            current.source !== previous.content.source || current.reading !== previous.content.reading) {
          throw new Error(`录音与课程原文、假名或引用版本不符 ${target.id}。`);
        }
        result.set(target.id, recording.sha256);
      }
    }
    if (result.size !== references.length || result.size !== archived.size || verified.size !== manifest.recordings) {
      throw new Error("N4 录音引用或素材覆盖不完整。");
    }
    return Object.fromEntries([...result].sort(([left], [right]) => left.localeCompare(right)));
  } finally {
    db.close();
  }
}

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
export function compileTrackedN4Course() {
  const draft = (name: string) => read(`docs/content-staging/n4/draft/${name}`);
  return compileN4Course({ lessons: read("content/n4/lessons.md"), questions: read("content/n4/questions.md"),
    vocabulary: draft("vocabulary.md"), grammar: draft("grammar.md"), materials: draft("materials.md"), sample: draft("teaching-cards.json") });
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const { values } = parseArgs({ options: { media: { type: "string" } } });
  if (!values.media) throw new Error("用法：node tools/build-n4-course.ts --media=.local/已审录音包");
  const { references, ...course } = compileTrackedN4Course();
  const audio = readN4StudyAudio(values.media, references);
  const pack = N4CoursePackage.parse({ format: 1, course, audio });
  const folder = realpathSync(values.media);
  const stage = join(folder, `.course-${process.pid}.json`);
  writeFileSync(stage, JSON.stringify(pack) + "\n", { flag: "wx" });
  try {
    renameSync(stage, join(folder, "course.json"));
  } finally {
    rmSync(stage, { force: true });
  }
  console.log(JSON.stringify({ version: course.version, modules: course.modules.length,
    lessons: course.modules.flatMap(({ lessons }) => lessons).length, recordings: Object.keys(audio).length }));
}
