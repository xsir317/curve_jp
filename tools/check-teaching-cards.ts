import { readFileSync } from "node:fs";
import { readN5TeachingCatalog } from "../src/content/load.ts";
import { validateTeachingCards } from "../src/content/teaching-cards.ts";

const [file, baselineDirectory, ...extra] = process.argv.slice(2);
if (!file || extra.length) throw new Error("用法为 node tools/check-teaching-cards.ts <卡片批次.json> [现用 N5 教学包目录]");

const baseline = baselineDirectory ? readN5TeachingCatalog(baselineDirectory) : undefined;
if (baselineDirectory && !baseline) throw new Error("基线目录缺少正式 N5 教学目录");
const batch = validateTeachingCards(JSON.parse(readFileSync(file, "utf8")), baseline ?? undefined);
console.log(JSON.stringify({
  cards: batch.cards.length,
  newPoints: batch.points.length,
  exercises: batch.exercises.length,
}, null, 2));
