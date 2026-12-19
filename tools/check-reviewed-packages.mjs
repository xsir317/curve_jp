import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { readN5TeachingCatalog } from "../src/content/load.ts";
import { loadN5StudyCurriculum } from "../src/content/n5-study-curriculum.ts";
import { checkQuestionReview } from "./check-question-review.ts";

const root = process.argv[2];
assert.ok(root, "请指定含 n5、n4、n3 和 advanced.sqlite 的本地目录");
const read = path => JSON.parse(readFileSync(path, "utf8"));
const database = path => {
  const db = new DatabaseSync(join(root, path), { readOnly: true });
  assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok", path);
  assert.equal(db.prepare("PRAGMA foreign_key_check").all().length, 0, path);
  return db;
};
const questions = new Map();
function add(id, question) {
  assert.ok(!questions.has(id), id);
  questions.set(id, question);
}
database("n4/n4-reviewed-media.sqlite").close();
const courses = [read(join(root, "n4/course.json")).course];
for (const file of ["n3/n3-reviewed-course.sqlite", "advanced.sqlite"]) {
  const db = database(file);
  for (const row of db.prepare("SELECT payload FROM reviewed_content_records WHERE kind='course'").all()) {
    courses.push(JSON.parse(row.payload).content);
  }
  db.close();
}
assert.equal(courses.length, 4);
for (const course of courses) {
  const lessons = course.modules.flatMap(m => m.lessons);
  for (const lesson of lessons) {
    for (const q of lesson.questions) {
      const dialogue = (q.audioClips ?? []).map(clip => {
        const line = lesson.cards.find(c => c.id === q.cardId).examples.find(e => e.audio === clip.audio);
        assert.equal(line.role, clip.role);
        return clip.role + "　" + line.text;
      });
      add(q.id, { ...q, prompt: [...dialogue, q.prompt].join("\n") });
    }
  }
  console.log(lessons[0].id, lessons.length, lessons.flatMap(l => l.questions).length);
}

const n5 = join(root, "n5");
const catalog = readN5TeachingCatalog(n5);
const { units } = loadN5StudyCurriculum(catalog, n5);
const total = checkQuestionReview(units); // Includes B and J against compiled units.
const db = database("n5/n5-content.sqlite");
for (const { id, payload } of db.prepare("SELECT id,payload FROM reviewed_content_records WHERE kind IN ('starter','concept')").all()) {
  const { content } = JSON.parse(payload);
  if (content.practice) {
    const { practice } = content;
    const lesson = catalog.starterLessons.find(l => l.id === id);
    assert.equal(lesson.substitution, practice.id);
    assert.equal(lesson.substitutionPractice.prompt, practice.prompt);
    add(practice.id, practice);
  }
  content.checks?.forEach((check, index) => add(id + "." + (index + 1), check));
}
db.close();
for (const { checks } of catalog.starterConcepts) {
  for (const check of checks) add(check.id, { ...check, accepted: [check.options[check.answer]] });
}
for (const clip of read("content-archive/n5/starter-20261219/review.json")) {
  const material = catalog.materials.find(m => m.id === clip.id);
  assert.equal(material.text, clip.text);
  assert.equal(material.reading, clip.reading);
  assert.equal(material.audio, "audio/n5review/" + clip.sha256 + ".mp3");
  const bytes = readFileSync(join(n5, "audio", clip.sha256 + ".mp3"));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), clip.sha256);
}
const rows = file => readFileSync("docs/reviews/2026-12-19-final-drafts/" + file + ".md", "utf8")
  .split(/\r?\n/u).filter(line => /^\| [A-J]\d+ \|/u.test(line))
  .map(line => line.split("|").slice(1, -1).map(s => s.trim()));
const blind = rows("blind");
const norm = value => value.replace(/<br>|\s/gu, "");
for (const [index, [code, id, , answer, feedback]] of rows("answers").entries()) {
  if (/^[BJ]/u.test(code)) continue;
  const unit = units.find(u => u.id === id);
  const q = questions.get(id) ?? unit?.questions.find(q => q.accepted.join("／") === answer);
  assert.ok(q, code);
  const text = q.prompt + (q.options?.length ? "　" + q.options.join("／") : "");
  assert.equal(norm(text), norm(blind[index][1]), code);
  assert.deepEqual(q.accepted, answer.split("／"), code);
  if (code === "A12") assert.ok(unit.explanation.includes(feedback));
  else if (feedback) assert.equal(norm(q.feedback), norm(feedback), code);
}
console.log("定稿与本地课包一致", total, "N5 单元", units.length, "练习", units.flatMap(u => u.questions).length);
