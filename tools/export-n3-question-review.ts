import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { loadN3CoursePackage } from "../src/content/n3-course.ts";
import type { N3Course, N3Question } from "../src/domain/n4-study.ts";

function markdownCell(value: string) {
  return value.replace(/[\\|]/gu, "\\$&").replace(/\r?\n/gu, "<br>");
}

type Package = ReturnType<typeof loadN3CoursePackage>;
type ReviewRow = { module: string; lesson: string; card: string; question: N3Question };

function reviewSources(directory: string, { manifest }: Package, pendingOnly: boolean) {
  const database = new DatabaseSync(join(directory, manifest.sqlite.path), { readOnly: true });
  try {
    const rows = database.prepare(`SELECT id, json_extract(payload, '$.review.source') AS source,
      json_extract(payload, '$.review.line') AS line FROM reviewed_content_records
      WHERE kind = 'exercise' AND (? = 0 OR json_extract(payload, '$.review.externalReview') = 'pending')`).all(Number(pendingOnly));
    return new Map(rows.map(({ id, source, line }) => [String(id), `${source}:${line}`]));
  } finally {
    database.close();
  }
}

function questionRows(course: N3Course): ReviewRow[] {
  return course.modules.flatMap((module) => module.lessons.flatMap((lesson) => {
    const cards = new Map(lesson.cards.map(({ id, title }) => [id, title]));
    return lesson.questions.map((question) => ({ module: `${module.id} ${module.title}`, lesson: lesson.id,
      card: cards.get(question.cardId) ?? question.cardId, question }));
  }));
}

function markdownRow(cells: string[]) {
  return `| ${cells.map(markdownCell).join(" | ")} |`;
}

function appendModuleRows(markdown: string[], groups: Map<string, string[]>, headings: string[]) {
  for (const [module, rows] of groups) {
    markdown.push(`## ${module}`, "", markdownRow(headings), markdownRow(headings.map(() => "---")), ...rows, "");
  }
}

function appendRow(groups: Map<string, string[]>, module: string, row: string) {
  if (!groups.has(module)) groups.set(module, []);
  groups.get(module)!.push(row);
}

function fullReview({ manifest, course }: Package, pending: Map<string, string>) {
  if (!pending.size) throw new Error("该批 N3 教学包未记录待外部复核的题目。");
  const markdown = [
    "# N3 词汇题外部复核表", "",
    `课程版本 \`${manifest.version}\`。课程批次 \`${manifest.batchVersion}\`。`, "",
    `共 ${pending.size} 道修改或新增题，项目发起人授权暂按已审状态入库。外部逐题复核待完成。`, "",
    "请按题目 ID 记录通过或修订意见。读音题检查义项和可接受读法，知义题检查正解唯一和干扰项，产出题检查空格可填项和可接受写法。", "",
  ];
  const groups = new Map<string, string[]>();
  for (const { module, lesson, card, question } of questionRows(course)) {
    const source = pending.get(question.id);
    if (!source) continue;
    pending.delete(question.id);
    appendRow(groups, module, markdownRow([lesson, card, question.id, question.dimension, question.prompt,
      question.accepted.join("／"), question.distractors?.join("／") ?? "", source, ""]));
  }
  if (pending.size) throw new Error("待外部复核的题目和包内课程不一致。");
  appendModuleRows(markdown, groups, ["课次", "词卡", "题目 ID", "维度", "题干", "接受答案", "动态干扰项池", "已审源行", "外部复核结论"]);
  return markdown.join("\n");
}

function byAssessment(rows: ReviewRow[]) {
  const groups = new Map<string, ReviewRow[]>();
  for (const row of rows) {
    const { cardId, item, dimension, kind } = row.question;
    const key = JSON.stringify([cardId, item, dimension, kind]);
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }
  return groups;
}

function displayFields({ card, lesson, question }: ReviewRow) {
  return {
    "题号": question.id, "课次": lesson, "词卡": card, "题型": question.kind,
    "维度": question.dimension, "知识点": question.item, "题干": question.prompt,
    "选项": question.options?.join("／") ?? "", "接受答案": question.accepted.join("／"),
    "动态干扰项池": question.distractors?.join("／") ?? "", "反馈": question.feedback,
    "证据": question.evidence ?? "",
  };
}

export function buildN3QuestionRevisionMarkdown(
  baseline: N3Course, candidate: N3Course, sources: ReadonlyMap<string, string>, batchVersion: string,
  labels = { baseline: "r2", candidate: "r3" },
) {
  const original = questionRows(baseline);
  const updated = questionRows(candidate);
  const matches = new Map(original.map((entry) => [entry.question.id, entry]));
  const originalIds = new Set(matches.keys());
  const updatedIds = new Set(updated.map(({ question }) => question.id));
  const oldAssessments = byAssessment(original.filter(({ question }) => !updatedIds.has(question.id)));
  const newAssessments = byAssessment(updated.filter(({ question }) => !originalIds.has(question.id)));
  for (const [key, oldRows] of oldAssessments) {
    const newRows = newAssessments.get(key);
    if (oldRows.length === 1 && newRows?.length === 1) matches.set(newRows[0].question.id, oldRows[0]);
  }

  const groups = new Map<string, string[]>();
  const matchedIds = new Set<string>();
  let revised = 0;
  let added = 0;
  for (const row of updated) {
    const { id } = row.question;
    const current = displayFields(row);
    const prior = matches.get(id);
    if (prior) matchedIds.add(prior.question.id);
    const previous = prior ? displayFields(prior) : undefined;
    const keys = Object.keys(current) as (keyof typeof current)[];
    const changed = previous ? keys.filter((key) => current[key] !== previous[key]) : [];
    if (previous && !changed.length) continue;
    const source = sources.get(id);
    if (!source) throw new Error(`N3 修订题缺少源文稿位置：${id}。`);
    if (prior) revised++;
    else added++;
    const details = keys.filter((key) => current[key] && !["题号", "课次", "词卡"].includes(key));
    appendRow(groups, row.module, markdownRow([`${row.lesson} ${row.card}`, id, prior ? changed.join("／") : "新增",
      details.map((key) => `${key}：${current[key]}`).join("\n"),
      previous ? changed.map((key) => `${key}：${previous[key] || "—"}`).join("\n") : "", source, ""]));
  }
  const removed = original.filter(({ question }) => !matchedIds.has(question.id));
  const markdown = [
    "# N3 题库修订外部复核表", "",
    `${labels.baseline} 对照版本 \`${baseline.version}\`。${labels.candidate} 候选版本 \`${candidate.version}\`。候选批次 \`${batchVersion}\`。`, "",
    `修订 ${revised} 道，新增 ${added} 道，移除 ${removed.length} 道。表中包含题干、答案、选项池、反馈或题号等实际变动的题目。`, "",
    "请在最后一栏按题号填写「通过」「需要修改」及具体意见。请核对题干和选项没有编写备注或直接提示答案，同音词语境能区分考查词义，接受答案与实际题意一致。动态干扰项池列出了可能抽取的全部选项。", "",
  ];
  appendModuleRows(markdown, groups, ["课次／词卡", "题目 ID", "变动", `${labels.candidate} 候选题面、判分与反馈`,
    `${labels.baseline} 变动前内容`, "源文稿", "外部复核结论"]);
  if (removed.length) markdown.push(`## 移除的 ${labels.baseline} 题目`, "",
    markdownRow(["课次／词卡", `${labels.baseline} 题目 ID`, "题干", "外部复核结论"]),
    markdownRow(["---", "---", "---", "---"]), ...removed.map(({ lesson, card, question }) =>
      markdownRow([`${lesson} ${card}`, question.id, question.prompt, ""])), "");
  return markdown.join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [directory, output, baseline, revisions, ...extraArguments] = process.argv.slice(2);
  const versions = revisions?.match(/^(r[1-9]\d*)\.\.(r[1-9]\d*)$/u);
  if (!directory || !output || extraArguments.length || (revisions && !versions)) {
    throw new Error("用法：node tools/export-n3-question-review.ts <N3 教学包目录> <新 Markdown 文件> [对照包目录 [r3..r4]]");
  }
  const candidate = loadN3CoursePackage(directory);
  const sources = reviewSources(directory, candidate, !baseline);
  const markdown = baseline
    ? buildN3QuestionRevisionMarkdown(loadN3CoursePackage(baseline).course, candidate.course, sources,
      candidate.manifest.batchVersion, versions ? { baseline: versions[1], candidate: versions[2] } : undefined)
    : fullReview(candidate, sources);
  writeFileSync(output, markdown, { encoding: "utf8", flag: "wx" });
}
