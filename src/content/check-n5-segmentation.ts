import { loadContent } from "./load.ts";
import { createN5Segmenter, type SegmentStatus } from "./n5-segmentation.ts";

const args = process.argv.slice(2);
if (args.length > 1 || (args[0] !== undefined && args[0] !== "--json")) {
  console.error("用法：npm run content:segment -- [--json]");
  process.exit(2);
}

const catalog = loadContent();
const segment = await createN5Segmenter(catalog);
const n5WordIds = new Set(catalog.knowledgePoints.flatMap((item) =>
  item.type === "word" && item.levels.includes("N5") ? [item.id] : []));
const counts: Record<SegmentStatus, number> = { listed: 0, reading: 0, outside: 0, unknown: 0, function: 0, punctuation: 0 };
const materials = catalog.materials.map(({ id, text, items, review }) => {
  const tokens = segment(text);
  for (const { status } of tokens) counts[status]++;
  const candidateIds = new Set(tokens.flatMap((token) => token.candidateIds));
  const annotatedWordIds = items.filter((item) => n5WordIds.has(item));
  const unmatchedWordIds = annotatedWordIds.filter((item) => !candidateIds.has(item));
  return { id, text, review: review.status, annotatedWordIds, unmatchedWordIds, tokens };
});
const summary = {
  materials: materials.length,
  drafts: materials.filter(({ review }) => review === "draft").length,
  counts,
  annotatedWords: materials.reduce((sum, { annotatedWordIds }) => sum + annotatedWordIds.length, 0),
  unmatchedWords: materials.reduce((sum, { unmatchedWordIds }) => sum + unmatchedWordIds.length, 0),
};

if (args[0] === "--json") {
  console.log(JSON.stringify({ summary, materials }, null, 2));
} else {
  console.log(`N5 分词校验 ${summary.materials} 条语料（草稿 ${summary.drafts} 条）`);
  console.log(`词形收录 ${counts.listed}，读法候选 ${counts.reading}，词表未收录 ${counts.outside}，分词未知 ${counts.unknown}`);
  console.log(`单列助词及助动词 ${counts.function}，标点及符号 ${counts.punctuation}`);
  console.log(`人工词汇标注 ${summary.annotatedWords} 处，其中 ${summary.unmatchedWords} 处没有候选`);
  for (const status of ["reading", "outside", "unknown"] as const) {
    const examples = materials.flatMap(({ id, tokens }) => tokens
      .filter((token) => token.status === status)
      .map(({ surface, lemma, position }) => `${id}@${position} ${surface}${lemma && lemma !== surface ? ` → ${lemma}` : ""}`));
    if (examples.length) console.log(`${status} 样例 ${examples.slice(0, 8).join("、")}`);
  }
  console.log("使用 --json 查看候选 ID、原句位置和未匹配的人工标注。");
}
