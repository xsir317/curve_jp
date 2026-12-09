import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import {
  getN3Course, loadN3Course, N3_CONTENT_BATCH_ID,
} from "../src/content/n3-course.ts";
import { buildN3Content, readN3Sources, writeN3CourseDatabase } from "../tools/build-n3-course.ts";

test("载入 N3 的八个模块、简卡和文字判分，保留跨级知识点", () => {
  const { course, batch } = buildN3Content(readN3Sources());
  assert.equal(batch.id, N3_CONTENT_BATCH_ID);
  assert.equal(course.modules.length, 8);
  const lessons = course.modules.flatMap(({ lessons }) => lessons);
  const cards = lessons.flatMap(({ cards }) => cards);
  const questions = lessons.flatMap(({ questions }) => questions);
  assert.equal(cards.filter(({ kind }) => kind === "vocabulary").length, 196);
  assert.equal(cards.filter(({ kind }) => kind === "grammar").length, 136);
  assert.equal(cards.filter(({ kind }) => kind === "contrast").length, 13);
  assert.equal(cards.filter(({ kind }) => kind === "scene").length, 8);
  assert.equal(cards.filter(({ kind, examples }) => kind === "vocabulary" && examples.length === 0).length, 16);
  const beans = cards.find(({ title }) => title === "豆");
  assert.match(beans?.examples[0]?.text ?? "", /弱火/u);
  const confusion = cards.find(({ title }) => title === "答案");
  assert.equal(confusion?.importance, "low");
  assert.match(confusion?.zhTrap ?? "", /答卷/u);
  assert.deepEqual(questions.filter(({ cardId }) => cardId === confusion?.id).map(({ dimension, evidence }) =>
    [dimension, evidence]), [["读音", undefined], ["知义", "weak"]]);
  assert.deepEqual(cards.find(({ title }) => title === "行う")?.pointIds, ["w.n4.v082"]);
  const humble = cards.find(({ id }) => id === "card.n3.kenjougo-tokushu-mousu");
  assert.deepEqual(humble?.pointIds, ["g.n4.kenjougo"]);
  assert.equal(humble?.title, "謙譲語「申す」");
  assert.doesNotMatch(humble?.explanation ?? "", /kenjougo/u);
  assert.equal(cards.find(({ id }) => id === "card.n3.reru-rareru-passive")?.title, "直接被动（〜れる／〜られる）");
  const totan = cards.find(({ id }) => id === "card.n3.ta-totan-ta-totan-ni");
  assert.equal(totan?.title, "Vた＋とたん（に）");
  assert.equal(totan?.explanation, "Vた＋とたん（に）。前项刚结束就出现超出预料的变化。「とたん」写作「途端」。");
  assert.deepEqual(cards.find(({ id }) => id === "card.n3.ni-yoru-to-ni-yoreba")?.pointIds, ["g.n4.ni-yoru-to"]);
  assert.equal(questions.filter(({ dimension }) => dimension === "听辨").length, 0);
  assert.ok(questions.some(({ dimension, kind }) => dimension === "知义" && kind === "choice"));
  assert.ok(cards.some(({ examples }) => examples.some(({ text }) => /来月は講座/u.test(text))));
  const sceneQuestion = questions.find(({ id }) => id === "n3-n3-m01-01");
  assert.match(sceneQuestion?.prompt ?? "", /^林：話し終わるたびに[^\n]+\n\n林每次/u);
  const study = batch.records.find(({ kind }) => kind === "course");
  assert.deepEqual(study?.payload, { review: { status: "draft" }, content: course });
  assert.ok(batch.records.some(({ kind }) => kind === "material"));
  assert.ok(batch.records.some(({ kind }) => kind === "point"));
});

test("N3 构建拒绝无法匹配的内容归属和重复编课", () => {
  const sources = readN3Sources();
  const firstLessonOwner = /(^\| n3-[\w-]+ \| [^|\n]+ \| )([0-9a-f]{10})\b/mu;
  const absentOwner = sources.lessons.replace(firstLessonOwner, (_, prefix) => `${prefix}0000000000`);
  assert.throws(() => buildN3Content({ ...sources, lessons: absentOwner }), /0000000000/u);
  const repeated = sources.lessons.replace(firstLessonOwner, "$1$2, $2");
  assert.throws(() => buildN3Content({ ...sources, lessons: repeated }), /重复/u);
});

test("N3 SQLite 入库可重跑，课程只从显式开发配置读取", (context) => {
  const folder = mkdtempSync(join(tmpdir(), "curve-n3-content-"));
  context.after(() => rmSync(folder, { recursive: true, force: true }));
  const file = join(folder, "n3.sqlite");
  const { course, batch } = buildN3Content(readN3Sources());
  assert.equal(writeN3CourseDatabase(file, batch), batch.records.length);
  assert.equal(writeN3CourseDatabase(file, batch), 0);
  assert.deepEqual(loadN3Course(file), course);
  assert.equal(getN3Course({ NODE_ENV: "production", CURVE_N3_CONTENT_DB: file }), null);
  assert.equal(getN3Course({ NODE_ENV: "test" }), null);
  assert.deepEqual(getN3Course({ NODE_ENV: "test", CURVE_N3_CONTENT_DB: file }), course);

  const learnerFile = join(folder, "learner.sqlite");
  const learner = new DatabaseSync(learnerFile);
  learner.exec("CREATE TABLE accounts (id TEXT)");
  learner.close();
  assert.throws(() => writeN3CourseDatabase(learnerFile, batch), /目标不是 Curve 内容库/u);

  const damaged = new DatabaseSync(file);
  damaged.prepare("UPDATE reviewed_content_records SET version = ? WHERE kind = 'course'").run("0".repeat(64));
  damaged.close();
  assert.throws(() => loadN3Course(file), /校验/u);
});
