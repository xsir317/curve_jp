import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { loadContent } from "../src/content/load.ts";
import { StarterStudy, StarterStudyError, type StarterStudyState } from "../src/server/starter-study.ts";

const catalog = loadContent();
const user = "starter-user";
const now = new Date("2026-12-01T01:20:00Z");

function current(state: StarterStudyState) {
  assert.ok(state.lesson);
  const { id, version } = state.lesson;
  return { lessonId: id, version };
}

test("起步课通过出口测试后开放，先听再读，听写答对后才显示对应汉字", () => {
  const database = new DatabaseSync(":memory:");
  try {
    let study = new StarterStudy(database, catalog, () => now);
    assert.deepEqual(study.view(user, false), { eligible: false, total: 3, completed: 0, lesson: null, nextLesson: null });
    assert.throws(() => study.act(user, false, { action: "start" }), StarterStudyError);
    assert.equal(study.view(user, true).nextLesson?.id, "starter.01");

    const initial = study.act(user, true, { action: "start" });
    assert.equal(initial.lesson?.id, "starter.01");
    assert.deepEqual(initial.lesson?.step, { kind: "listen", audio: [
      "/audio/n5/s.starter.01.a.mp3", "/audio/n5/s.starter.01.b.mp3",
    ] });
    assert.deepEqual(study.act(user, true, { action: "start" }), initial);
    assert.equal(study.view("someone-else", true).lesson, null);

    const reading = study.act(user, true, { action: "advance", ...current(initial) });
    assert.equal(reading.lesson?.step.kind, "read");
    assert.deepEqual(reading.lesson.step.dialogue.map((line) => line.reading), ["それはみずですか。", "これはおちゃです。"]);
    assert.ok(reading.lesson.step.dialogue.every((line) => !("text" in line)));
    assert.ok(reading.lesson.step.words.some((word) => word.reading === "みず" && word.audio?.startsWith("/audio/n5/")));
    assert.ok(reading.lesson.step.words.every((word) => !("form" in word)));
    assert.ok(reading.lesson.step.patterns.some(({ pattern }) => pattern.includes("です")));

    const dictation = study.act(user, true, { action: "advance", ...current(reading) });
    assert.deepEqual(dictation.lesson?.step, { kind: "dictation", audio: "/audio/n5/s.starter.01.a.mp3", incorrect: false });
    assert.throws(() => study.act(user, true, { action: "advance", ...current(dictation) }), StarterStudyError);
    const incorrect = study.act(user, true, { action: "answer", ...current(dictation), answer: "それは水ですか" });
    assert.equal(incorrect.lesson?.version, dictation.lesson!.version + 1);
    assert.deepEqual(incorrect.lesson?.step, { kind: "dictation", audio: "/audio/n5/s.starter.01.a.mp3", incorrect: true });
    assert.throws(() => study.act(user, true, { action: "answer", ...current(dictation), answer: "a" }), StarterStudyError);
    study = new StarterStudy(database, catalog, () => now);
    assert.deepEqual(study.view(user, true), incorrect);

    const correct = study.act(user, true, { action: "answer", ...current(incorrect), answer: "ＳＯＲＥ ha mizu desu ka？" });
    assert.deepEqual(correct.lesson?.step, { kind: "dictation-result", audio: "/audio/n5/s.starter.01.a.mp3",
      reading: "それはみずですか。", text: "それは水ですか。", zh: "那是水吗？" });
    const replacement = study.act(user, true, { action: "advance", ...current(correct) });
    assert.deepEqual(replacement.lesson?.step, { kind: "substitution", zh: "那是茶吗？", incorrect: false });
    const wrongReplacement = study.act(user, true, { action: "answer", ...current(replacement), answer: "それはみずですか" });
    assert.deepEqual(wrongReplacement.lesson?.step, { kind: "substitution", zh: "那是茶吗？", incorrect: true });
    const reread = study.act(user, true, { action: "reread", ...current(wrongReplacement) });
    assert.equal(reread.lesson?.step.kind, "read");
    assert.equal(reread.lesson.step.resumeAt, "substitution");
    study = new StarterStudy(database, catalog, () => now);
    assert.deepEqual(study.view(user, true), reread);
    const resumed = study.act(user, true, { action: "advance", ...current(reread) });
    assert.deepEqual(resumed.lesson?.step, { kind: "substitution", zh: "那是茶吗？", incorrect: false });
    assert.deepEqual(database.prepare(`
      SELECT kind, submitted_at, correct FROM starter_study_answers WHERE user_id = ? ORDER BY version
    `).all(user).map((row) => ({ ...row })), [
      { kind: "dictation", submitted_at: now.toISOString(), correct: 0 },
      { kind: "dictation", submitted_at: now.toISOString(), correct: 1 },
      { kind: "substitution", submitted_at: now.toISOString(), correct: 0 },
    ]);
  } finally {
    database.close();
  }
});

test("重新加载后保留完成记录和学习断点，三节课程只能依次学习", () => {
  const database = new DatabaseSync(":memory:");
  try {
    let study = new StarterStudy(database, catalog);
    const materials = new Map(catalog.materials.map((material) => [material.id, material]));
    for (const [index, lesson] of catalog.starterLessons.entries()) {
      const initial = study.act(user, true, { action: "start" });
      assert.equal(initial.lesson?.id, lesson.id);
      assert.equal(initial.completed, index);
      assert.equal(initial.nextLesson, null);
      assert.throws(() => study.act(user, true, {
        action: "advance", lessonId: "starter.99", version: current(initial).version,
      }), StarterStudyError);
      let state = study.act(user, true, { action: "advance", ...current(initial) });
      state = study.act(user, true, { action: "advance", ...current(state) });
      const dictationAnswer = lesson.id === "starter.02" ? "Toshokan ni hon ga arimasu." : materials.get(lesson.dictation)!.reading;
      state = study.act(user, true, { action: "answer", ...current(state), answer: dictationAnswer });
      assert.equal(state.lesson?.step.kind, "dictation-result");
      state = study.act(user, true, { action: "advance", ...current(state) });
      study = new StarterStudy(database, catalog);
      assert.deepEqual(study.view(user, true), state);
      assert.equal(state.lesson?.step.kind, "substitution");
      state = study.act(user, true, { action: "answer", ...current(state), answer: materials.get(lesson.substitution)!.reading });
      assert.equal(state.lesson?.step.kind, "substitution-result");
      state = study.act(user, true, { action: "advance", ...current(state) });
      assert.equal(state.lesson?.step.kind, "complete");
      assert.equal(state.completed, index + 1);
      assert.equal(state.nextLesson?.id, catalog.starterLessons[index + 1]?.id);
      assert.deepEqual(study.view(user, true), state);
    }
    assert.equal(study.act(user, true, { action: "start" }).completed, 3);
  } finally {
    database.close();
  }
});
