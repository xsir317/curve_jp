import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { readAdvancedCourseSources } from "../tools/advanced-course-sources.ts";

test("N2 与 N1 的定稿源保留完整的课次、教学行、材料和题目", () => {
  for (const [level, expected] of [
    ["N2", [146, 191, 93, 84, 393]],
    ["N1", [153, 189, 93, 120, 412]],
  ] as const) {
    const modules = readAdvancedCourseSources(level);
    assert.equal(modules.length, 8);
    const counts = [0, 0, 0, 0, 0];
    const allIds = new Set<string>();
    for (const module of modules) {
      assert.equal(module.lessons.length, 3);
      const lessonIds = new Set(module.lessons.map(({ id }) => id));
      const sentences = module.materials.flatMap(({ sentences }) => sentences);
      const rows = [...module.grammar, ...module.vocabulary, ...module.kanji, ...sentences, ...module.questions];
      for (const row of rows) {
        assert.ok(lessonIds.has(row.lessonId), row.id);
        assert.ok(row.sourceLine > 0);
        assert.ok(!allIds.has(row.id), row.id);
        allIds.add(row.id);
      }
      [module.grammar.length, module.vocabulary.length, module.kanji.length, sentences.length, module.questions.length]
        .forEach((count, index) => { counts[index] += count; });
    }
    assert.deepEqual(counts, expected);
  }
});

test("明确区分接续输入、全文重组与星位选择，保留审定反馈", () => {
  const [n2] = readAdvancedCourseSources("N2");
  const input = n2.questions.find(({ id }) => id === "N2-M01-Q04")!;
  assert.equal(input.kind, "text");
  assert.deepEqual(input.expected, ["確認した", "かくにんした"]);
  assert.deepEqual(input.targetIds, ["N2-M01-G04"]);
  assert.equal(input.lessonId, "N2-M01-L01");
  assert.match(input.feedback, /完成后才能做后项/);
  const reordered = n2.questions.find(({ id }) => id === "N2-M01-Q05")!;
  assert.equal(reordered.kind, "reorder");
  assert.deepEqual(reordered.expected, ["D→B→A→C"]);
  assert.deepEqual(reordered.options.map(({ id }) => id), ["A", "B", "C", "D"]);
  const labelledReading = readAdvancedCourseSources("N2")[2].questions.find(({ id }) => id === "N2-M03-Q29")!;
  assert.equal(labelledReading.sourceType, "读音");
  assert.equal(labelledReading.kind, "choice");
  assert.equal(labelledReading.options.find(({ id }) => id === labelledReading.expected[0])?.text, "ちょうさ");
  const star = readAdvancedCourseSources("N1")[2].questions.find(({ id }) => id === "N1-M03-Q50")!;
  assert.equal(star.kind, "choice");
  assert.deepEqual(star.expected, ["A"]);
  assert.match(star.prompt, /★/);
  const shikou = readAdvancedCourseSources("N1")[0].vocabulary.find(({ id }) => id === "N1-M01-V07")!;
  assert.equal(shikou.reading, "しこう");
  assert.deepEqual(shikou.readings, ["しこう", "せこう"]);
  const fukkyuu = readAdvancedCourseSources("N1")[4].kanji.find(({ id }) => id === "N1-M05-K11")!;
  assert.equal(fukkyuu.reading, "ふく");
  assert.equal(fukkyuu.readingLabel, "音读 ふく（词中促音化）");
  assert.deepEqual(fukkyuu.examples, [{ form: "復旧", reading: "ふっきゅう" }]);
});

test("四道中文释义题匹配定稿题面、选项和正答位置", () => {
  const questions = (["N2", "N1"] as const).flatMap((level) =>
    readAdvancedCourseSources(level).flatMap(({ questions }) => questions),
  );
  const revised = [
    { id: "N2-M01-Q24", prompt: "「応募の締め切りは金曜日です。」这里的「締め切り」是什么？", answer: "A",
      options: ["报名截止日期", "活动举办日期", "报名结果公布日"] },
    { id: "N2-M08-Q03", prompt: "「案内が分かりにくかったばかりか、当日は受付の場所まで変わっていた。」接待地点变了怎样与通知难懂相连？", answer: "C",
      options: ["接待地点变了，是为解决通知难懂而作的改善", "两者是同一件事，后半句仅换一种说法", "在通知已难懂的基础上，接待地点变了使问题进一步加重"] },
    { id: "N1-M06-Q27", prompt: "「試用した人から、案内図が見えにくいという指摘があった。」试用者做了什么？", answer: "B",
      options: ["说明自己已经换上了清晰的导览图", "指出导览图看不清楚", "宣布决定撤下导览图"] },
    { id: "N1-M07-Q30", prompt: "「控室の使い方など、出演者の心得を事前に配った。」出演者收到的是什么？", answer: "B",
      options: ["上次表演结束后的观众感想", "参加节目时应牢记的注意事项", "关于候场室名称和历史的介绍"] },
  ];
  for (const { id, prompt, answer, options } of revised) {
    const question = questions.find((question) => question.id === id);
    assert.ok(question, id);
    assert.equal(question.prompt, prompt, id);
    assert.deepEqual(question.expected, [answer], id);
    assert.deepEqual(question.options.map(({ text }) => text), options, id);
  }
});

test("阅读题关联实际分句、子材料、对话说话者和附表", () => {
  const modules = readAdvancedCourseSources("N2");
  const m08 = modules[7];
  const passage = m08.materials[2];
  assert.equal(passage.id, "N2-M08-R03");
  assert.equal(passage.sentences.length, 6);
  assert.equal(passage.sentences[3].role, "佐藤");
  assert.match(passage.sentences[5].text, /一組二人まで/);
  assert.deepEqual(passage.attachments[0].rows[2], ["C室", "17:30～19:00", "不要", "3人"]);
  const question = m08.questions.find(({ id }) => id === "N2-M08-Q38")!;
  assert.deepEqual(question.materialIds, [passage.id]);
  assert.deepEqual(question.materialSentenceIds, passage.sentences.map(({ id }) => id));
  assert.equal(question.lessonId, "N2-M08-L03");
  const combined = m08.questions.find(({ id }) => id === "N2-M08-Q37")!;
  assert.deepEqual(combined.materialIds, ["N2-M08-R01", "N2-M08-R02"]);
  assert.equal(combined.lessonId, "N2-M08-L02");
  assert.match(modules[6].materials[0].sentences[0].role ?? "", /\S/u);
  const n1 = readAdvancedCourseSources("N1");
  assert.match(n1[7].materials[1].sentences[3].heading ?? "", /資料 B/);
  const fromA = n1[4].questions.find(({ id }) => id === "N1-M05-Q44")!;
  assert.match(fromA.prompt, /^資料 A の来場者/);
  assert.equal(fromA.options.length, 3);
});

test("导入拒绝未定义的选项答案并报告源文件、行号和题号", (context) => {
  const root = mkdtempSync(join(tmpdir(), "curve-advanced-source-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const relative = "docs/content-staging/n2/draft";
  cpSync(relative, join(root, relative), { recursive: true });
  const relativeFile = `${relative}/m01/questions.md`;
  const file = join(root, relativeFile);
  const original = readFileSync(file, "utf8");
  const sourceLine = original.split(/\r?\n/u).findIndex((line) => line.startsWith("| N2-M01-Q01 |")) + 1;
  writeFileSync(file, original.replace(/(\| N2-M01-Q01 \|[^\r\n]+?) \| A \|/u, "$1 | F |"), "utf8");
  assert.throws(
    () => readAdvancedCourseSources("N2", root),
    (error: unknown) => error instanceof Error &&
      error.message.includes(`${relativeFile}:${sourceLine}`) && error.message.includes("N2-M01-Q01"),
  );
});

test("补审题行保留自己的回执，拒绝空回执与目录外路径", (context) => {
  const root = mkdtempSync(join(tmpdir(), "curve-advanced-review-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const draft = "docs/content-staging/n2/draft";
  cpSync(draft, join(root, draft), { recursive: true });
  const file = join(root, draft, "m01/questions.md");
  const original = readFileSync(file, "utf8");
  const receipt = "docs/reviews/supplement-recheck.md";
  const withReview = (path: string) => `${original}\n## 补审题\n\n` +
    `| 题号 | 目标 | 题型 | 题面 | 正答 | 反馈 | 外审回执 |\n` +
    `| --- | --- | --- | --- | --- | --- | --- |\n` +
    `| N2-M01-Q49 | G01 | 理解 | 这个说法表示什么？ A 顺序　B 时间　C 地点 | A | 这里表达顺序。 | ${path} |\n`;

  writeFileSync(file, withReview(receipt), "utf8");
  const [module] = readAdvancedCourseSources("N2", root);
  assert.equal(module.questions.find(({ id }) => id === "N2-M01-Q49")?.receipt, receipt);
  assert.equal(module.questions.find(({ id }) => id === "N2-M01-Q01")?.receipt, undefined);

  for (const invalid of ["", "docs/reviews/../outside.md"]) {
    writeFileSync(file, withReview(invalid), "utf8");
    assert.throws(() => readAdvancedCourseSources("N2", root), /N2-M01-Q49.*外审回执/u);
  }
});
