import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { loadN3CoursePackage } from "../src/content/n3-course.ts";

function markdownCell(value: string) {
  return value.replace(/[\\|]/gu, "\\$&").replace(/\r?\n/gu, "<br>");
}

const [directory, output, ...extraArguments] = process.argv.slice(2);
if (!directory || !output || extraArguments.length) {
  throw new Error("用法：node tools/export-n3-question-review.ts <N3 教学包目录> <新 Markdown 文件>");
}

const { manifest, course } = loadN3CoursePackage(directory);
const database = new DatabaseSync(join(directory, manifest.sqlite.path), { readOnly: true });
let pending: Map<string, string>;
try {
  const rows = database.prepare(`SELECT id, json_extract(payload, '$.review.source') AS source,
    json_extract(payload, '$.review.line') AS line FROM reviewed_content_records
    WHERE kind = 'exercise' AND json_extract(payload, '$.review.externalReview') = 'pending'`).all();
  pending = new Map(rows.map(({ id, source, line }) => [String(id), `${source}:${line}`]));
} finally {
  database.close();
}
if (!pending.size) throw new Error("该批 N3 教学包未记录待外部复核的题目。");

const markdown = [
  "# N3 词汇题外部复核表", "",
  `课程版本 \`${manifest.version}\`。课程批次 \`${manifest.batchVersion}\`。`, "",
  `共 ${pending.size} 道修改或新增题，项目发起人授权暂按已审状态入库。外部逐题复核待完成。`, "",
  "请按题目 ID 记录通过或修订意见。读音题检查义项和可接受读法，知义题检查正解唯一和干扰项，产出题检查空格可填项和可接受写法。", "",
];
for (const module of course.modules) {
  const rows: string[] = [];
  for (const lesson of module.lessons) {
    const cards = new Map(lesson.cards.map(({ id, title }) => [id, title]));
    for (const question of lesson.questions) {
      const source = pending.get(question.id);
      if (!source) continue;
      pending.delete(question.id);
      const cells = [lesson.id, cards.get(question.cardId) ?? question.cardId, question.id, question.dimension,
        question.prompt, question.accepted.join("／"), question.distractors?.join("／") ?? "", source, ""];
      rows.push(`| ${cells.map(markdownCell).join(" | ")} |`);
    }
  }
  if (rows.length) markdown.push(`## ${module.id} ${module.title}`, "",
    "| 课次 | 词卡 | 题目 ID | 维度 | 题干 | 接受答案 | 动态干扰项池 | 已审源行 | 外部复核结论 |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- |", ...rows, "");
}
if (pending.size) throw new Error("待外部复核的题目和包内课程不一致。");
writeFileSync(output, markdown.join("\n"), { encoding: "utf8", flag: "wx" });
