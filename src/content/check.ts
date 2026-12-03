import { existsSync } from "node:fs";
import { loadContent } from "./load.ts";
import { contentAudioFile } from "./n5-mounted-content.ts";
import { checkRegularReadingContent } from "./regular-reading.ts";
import { readFixedListeningPilot, readMountedFixedListening } from "./fixed-listening.ts";
import { loadMediaRecommendations } from "./media-recommendations.ts";

const { knowledgePoints, materials, starterLessons, starterTextReadings, explanations, vocabularyAudio, vocabularySkeleton, grammarSkeleton, kanaDiscrimination,
  kanaParticleNotes, kanaConcepts, n5Reference } = loadContent();
checkRegularReadingContent({ knowledgePoints });
readFixedListeningPilot();
const mediaRecommendations = loadMediaRecommendations();
const mountedDirectory = process.env.CURVE_N5_CONTENT_DIR;
const mountedListening = mountedDirectory && readMountedFixedListening(mountedDirectory);
const kana = knowledgePoints.filter((item) => item.type === "kana");
const words = knowledgePoints.filter((item) => item.type === "word");
const wordForms = new Set(words.map(({ form }) => form));
const grammar = knowledgePoints.filter((item) => item.type === "grammar");
const kanji = knowledgePoints.filter((item) => item.type === "kanji_reading");
const drafts = materials.filter(({ review }) => review.status === "draft");
const kanaAudio = new Set([
  ...kana.map(({ audio }) => audio),
  ...kanaDiscrimination.flatMap(({ options }) => options.map(({ audio }) => audio)),
].filter((audio) => audio !== undefined));
const approvedMaterialAudio = materials.flatMap(({ review, audio }) => review.status === "approved" && audio ? [audio] : []);
for (const audio of new Set([...approvedMaterialAudio, ...vocabularyAudio.map(({ audio }) => audio)])) {
  const path = contentAudioFile(audio);
  if (!path || !existsSync(path)) throw new Error("缺少录音文件 " + audio);
}

console.log("内容校验通过");
console.log(`假名 ${kana.length} 项，N5 词汇骨架 ${vocabularySkeleton.length} 个词形`);
console.log(`N5 语法骨架 ${grammarSkeleton.length} 条，平假名辨音题 ${kanaDiscrimination.length} 组，音频 ${kanaAudio.size} 份`);
console.log(`假名读音专栏 ${kanaParticleNotes.length} 张，假名概念 ${kanaConcepts.length} 项`);
console.log(`教学样例 ${wordForms.size} 个词形（${words.length} 个义项），语法 ${grammar.length} 条`);
console.log(`语料 ${materials.length} 条（待审核 ${drafts.length} 条），讲解 ${explanations.length} 份`);
console.log(`起步期固定课程 ${starterLessons.length} 节`);
console.log(`起步手册文字阅读 ${starterTextReadings.length} 份`);
console.log(`日语影视推荐 ${mediaRecommendations.length} 部`);
if (mountedListening) console.log(`挂载的已审固定听力 ${mountedListening.length} 份`);
if (n5Reference) console.log(`正式 N5 教学库含 ${kanji.length} 项汉字读音，${n5Reference.concepts.length} 张已审概念和 ${n5Reference.quantities.length} 条数量与时间语料`);
