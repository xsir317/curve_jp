import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { toRomaji } from "wanakana";
import { loadContent } from "../src/content/load.ts";
import { LearningCycle } from "../src/server/learning.ts";

type Question = NonNullable<NonNullable<ReturnType<LearningCycle["view"]>["lesson"]>["question"]>;

test("平假名课可继续，答案只由服务器判定，下一次到期可以复习", () => {
  const database = new DatabaseSync(":memory:");
  try {
    const catalog = loadContent();
    let now = new Date("2026-11-30T01:00:00.000Z");
    const clock = () => now;
    let learner = new LearningCycle(database, catalog, clock);
    const user = "learner-first";

    assert.equal(learner.view(user, 5).progress.learned, 0);
    const initial = learner.start(user, 5);
    assert.equal(initial.lesson?.question?.kind, "learn");
    assert.equal(initial.lesson?.question?.prompt, "あ");

    learner = new LearningCycle(database, catalog, clock);
    assert.deepEqual(learner.view(user, 5).lesson, initial.lesson);
    const known = new Map(catalog.knowledgePoints.filter((item) => item.type === "kana")
      .map((item) => [item.form, item.reading]));
    let current: Question | null = initial.lesson?.question ?? null;
    let firstAnswer: string | undefined;
    let firstCorrect: string | undefined;
    let practicedWord = false;
    while (current) {
      const step: Question = current;
      let value = "";
      if (step.kind === "read") {
        value = known.get(step.prompt ?? "") ?? "";
      } else if (step.kind === "listen") {
        assert.equal(step.prompt, undefined);
        assert.equal(learner.audioFile("other-user", step.id), null);
        const match = /\/u([0-9a-f]+)\.mp3$/.exec(learner.audioFile(user, step.id) ?? "");
        assert.ok(match);
        value = String.fromCodePoint(Number.parseInt(match[1], 16));
      } else if (step.kind === "word") {
        value = toRomaji(step.prompt ?? "");
        practicedWord = true;
      }
      const result: ReturnType<LearningCycle["answer"]> = learner.answer(user, 5, step.id, value, 600);
      if (step.kind === "read" || step.kind === "listen") {
        assert.equal(result.feedback?.correct, true);
        firstAnswer ??= step.id;
        firstCorrect ??= value;
      }
      current = result.state.lesson?.question ?? null;
    }

    const completed = learner.view(user, 5);
    assert.equal(practicedWord, true);
    assert.ok(completed.progress.learned > 0);
    assert.ok(completed.progress.recognition > 0);
    assert.ok(completed.progress.listening > 0);
    assert.ok(completed.progress.nextDue);
    assert.ok(firstAnswer);
    learner.answer(user, 5, firstAnswer, firstCorrect ?? "", 600);
    assert.deepEqual(learner.view(user, 5).progress, completed.progress);
    assert.equal(learner.view("other-user", 5).progress.learned, 0);

    now = new Date("2026-12-03T01:00:00.000Z");
    assert.ok(learner.view(user, 5).due > 0);
    const review = learner.start(user, 5).lesson?.question;
    assert.ok(review?.kind === "read" || review?.kind === "listen");
  } finally {
    database.close();
  }
});

test("日课结束后，同一天到期的 FSRS 卡片也能复习", () => {
  const database = new DatabaseSync(":memory:");
  try {
    let now = new Date("2026-11-30T01:00:00.000Z");
    const learner = new LearningCycle(database, loadContent(), () => now);
    const user = "early-review";
    const initial = learner.start(user, 1);
    let state = initial;
    for (const answer of ["", "a", "あ"]) {
      const question = state.lesson?.question;
      assert.ok(question);
      state = learner.answer(user, 1, question.id, answer, 400).state;
    }

    assert.equal(state.dailyCompleted, true);
    assert.ok(state.progress.nextDue);
    now = new Date(Date.parse(state.progress.nextDue) + 1_000);
    assert.ok(learner.view(user, 1).due > 0);
    const review = learner.start(user, 1);
    assert.equal(review.day, initial.day);
    assert.notEqual(review.lesson?.id, initial.lesson?.id);
    assert.match(review.lesson?.question?.kind ?? "", /^(read|listen)$/);
    assert.equal(review.newItems, 0);
  } finally {
    database.close();
  }
});

test("出口测试检查 20 词、计时和再次作答", () => {
  const database = new DatabaseSync(":memory:");
  try {
    const now = new Date("2026-11-30T01:00:00.000Z");
    const catalog = loadContent();
    const learner = new LearningCycle(database, catalog, () => now);
    const user = "exit-test";
    assert.throws(() => learner.start(user, 5, "exit"), /出口测试/);
    const daily = learner.start(user, 5).lesson;
    assert.ok(daily);

    const addEvidence = database.prepare(`
      INSERT INTO learning_answers (user_id, session_id, question_id, evidence_json, response_ms)
      VALUES (?, ?, ?, ?, 1000)
    `);
    for (const item of catalog.knowledgePoints) {
      if (item.type !== "kana" || !/^[ぁ-ゖ]$/u.test(item.form)) continue;
      for (const dim of ["认读", "听辨"]) {
        addEvidence.run(user, daily.id, `${item.id}-${dim}`, JSON.stringify({
          user, item: item.id, dim, outcome: "pass", evidence: "strong", modality: "typed", ts: now.toISOString(),
        }));
      }
    }
    database.prepare("UPDATE learning_sessions SET cursor = step_count WHERE id = ?").run(daily.id);

    for (const responseMs of [3_001, 3_000]) {
      let state = learner.start(user, 5, "exit");
      assert.equal(state.lesson?.mode, "exit");
      for (let index = 0; index < 20; index += 1) {
        const question = state.lesson?.question;
        assert.ok(question?.prompt);
        state = learner.answer(user, 5, question.id, question.prompt, responseMs).state;
      }
      assert.deepEqual(state.exitResult, { total: 20, correct: 20, averageMs: responseMs, passed: responseMs === 3_000 });
    }
    assert.equal(learner.view(user, 5).progress.exitPassed, true);
  } finally {
    database.close();
  }
});
