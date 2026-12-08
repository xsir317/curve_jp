import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadContent } from "../src/content/load.ts";
import type { StarterStudyState } from "../src/domain/study.ts";
import { openDatabase } from "../src/server/database.ts";
import { appendLearnerMilestone, readLearnerEvents, type LearnerAttemptEvent, type LearnerMilestoneEvent } from "../src/server/learner-events.ts";
import { readTodayLearningActivity } from "../src/server/learning-activity.ts";
import { StarterStudy, StarterStudyError } from "../src/server/starter-study.ts";

const catalog = loadContent();
const user = "starter-user";
const now = new Date("2026-12-01T01:20:00Z");

function audioUrl(path: string) {
  const bytes = readFileSync(new URL(`../content${path}`, import.meta.url));
  return `${path}?v=${createHash("sha256").update(bytes).digest("hex").slice(0, 16)}`;
}

function current(state: StarterStudyState) {
  assert.ok(state.lesson);
  const { id, version } = state.lesson;
  return { lessonId: id, version };
}

test("已审教学包的每道替换题都有原句或句型提示，第 4 课只引用学生句", {
  skip: !process.env.CURVE_N5_CURRICULUM_CHECK_DIR && "需设置 CURVE_N5_CURRICULUM_CHECK_DIR",
}, () => {
  const priorDirectory = process.env.CURVE_N5_CONTENT_DIR;
  process.env.CURVE_N5_CONTENT_DIR = process.env.CURVE_N5_CURRICULUM_CHECK_DIR!;
  const database = openDatabase(":memory:");
  try {
    const mounted = loadContent();
    const study = new StarterStudy(database, mounted, () => now);
    const hintLessons: string[] = [];
    let referenceCount = 0;
    assert.equal(mounted.starterLessons.length, 34);
    for (const lesson of mounted.starterLessons) {
      const userId = lesson.id;
      if (lesson.optional) {
        for (const core of mounted.starterLessons.filter(({ optional }) => !optional)) {
          appendLearnerMilestone(database, { userId, kind: "starter_completed", targetId: core.id, occurredAt: now.toISOString() });
        }
      }
      database.prepare("INSERT INTO starter_study_progress (user_id, lesson_id, stage, version) VALUES (?, ?, 'substitution', 0)")
        .run(userId, lesson.id);
      const state = study.view(userId, true);
      const step = state.lesson?.step;
      assert.ok(step?.kind === "substitution", lesson.id);
      if (step.patternHint) {
        assert.equal(step.sourceSentence, undefined, lesson.id);
        hintLessons.push(lesson.id);
        continue;
      }
      assert.ok(step.sourceSentence, lesson.id);
      referenceCount++;
      const material = mounted.materials.find(({ id }) => id === lesson.substitution)!;
      const accepted = study.act(userId, true, { action: "answer", ...current(state), answer: material.reading });
      assert.equal(accepted.lesson?.step.kind, "substitution-result", lesson.id);
      if (lesson.id === "starter.04") {
        assert.deepEqual(step.sourceSentence, { text: "私は学生です。", reading: "わたしはがくせいです。" });
      }
    }
    assert.equal(referenceCount, 31);
    assert.deepEqual(hintLessons, ["starter.11", "starter.17", "starter.30"]);
  } finally {
    database.close();
    if (priorDirectory === undefined) delete process.env.CURVE_N5_CONTENT_DIR;
    else process.env.CURVE_N5_CONTENT_DIR = priorDirectory;
  }
});

const lessonReadings = new Map([
  ["starter.01", ["それ", "これ", "みず", "おちゃ"]],
  ["starter.02", ["へや", "ほん", "としょかん", "ある"]],
  ["starter.03", ["あさ", "のむ"]],
]);

test("句型替换可以查看参考答案并完成课次，查看保留断点且不计为答对", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  const study = new StarterStudy(database, catalog, () => now);
  database.prepare("INSERT INTO starter_study_progress (user_id, lesson_id, stage, version) VALUES (?, 'starter.01', 'dictation', 0)").run(user);
  const dictation = study.view(user, true);
  assert.throws(() => study.act(user, true, { action: "reveal", ...current(dictation) }), StarterStudyError);
  const passed = study.act(user, true, { action: "answer", ...current(dictation), answer: "それはみずですか" });
  const question = study.act(user, true, { action: "advance", ...current(passed) });
  const wrong = study.act(user, true, { action: "answer", ...current(question), answer: "わかりません" });
  const reveal = { action: "reveal" as const, ...current(wrong) };
  const shown = study.act(user, true, reveal);
  assert.equal(shown.completed, 0);
  assert.deepEqual(shown.lesson?.step, {
    kind: "substitution-result", revealed: true, text: "それはお茶ですか。", reading: "それはおちゃですか。",
    zh: "那是茶吗？", audio: audioUrl("/audio/n5/s.starter.01.practice.mp3"),
  });
  assert.throws(() => study.act(user, true, reveal), StarterStudyError);
  assert.deepEqual(new StarterStudy(database, catalog, () => now).view(user, true), shown);
  const report = study.currentReportTarget(user, reveal.lessonId, shown.lesson!.version);
  assert.equal(report?.acceptsInput, false);
  assert.equal(report?.context.correct, undefined);
  const attempts = readLearnerEvents(database, user).filter((event): event is LearnerAttemptEvent => event.kind === "attempt");
  assert.deepEqual(attempts.map(({ correct, stage }) => [correct, stage]), [
    [true, "dictation"], [false, "substitution"], [null, "substitution"],
  ]);
  assert.equal(attempts[2].submission, undefined);
  assert.equal(attempts[2].evidence, null);
  const completed = study.act(user, true, { action: "advance", ...current(shown) });
  assert.equal(completed.completed, 1);
  assert.equal(completed.nextLesson?.id, "starter.02");
});

function advanceToDictation(study: StarterStudy, state: StarterStudyState) {
  const readings = lessonReadings.get(current(state).lessonId)!;
  let next = study.act(user, true, { action: "advance", ...current(state) });
  for (const reading of readings) {
    assert.equal(next.lesson?.step.kind, "word");
    next = study.act(user, true, { action: "answer", ...current(next), answer: reading });
    assert.equal(next.lesson?.step.kind, "word-result");
    next = study.act(user, true, { action: "advance", ...current(next) });
  }
  assert.equal(next.lesson?.step.kind, "dictation");
  return next;
}

test("选修课在核心课全部完成后手动开始，续做和完成均不改核心课进度", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  const extension = { ...catalog.starterLessons[0], id: "starter.26", optional: true } as const;
  const optionalCatalog = { ...catalog, starterLessons: [...catalog.starterLessons, extension] };
  let study = new StarterStudy(database, optionalCatalog, () => now);
  const startOptional = { action: "start-optional" } as const;
  assert.equal(study.view(user, true).total, catalog.starterLessons.length);
  assert.equal(study.view(user, true).optional, undefined);
  assert.throws(() => study.act(user, true, startOptional), StarterStudyError);

  for (const { id } of catalog.starterLessons) {
    appendLearnerMilestone(database, { userId: user, kind: "starter_completed", targetId: id, occurredAt: now.toISOString() });
  }
  const graduated = study.view(user, true);
  assert.equal(graduated.completed, graduated.total);
  assert.equal(graduated.nextLesson, null);
  assert.equal(graduated.optional?.completed, 0);
  assert.equal(graduated.optional?.total, 1);
  assert.equal(graduated.optional?.nextLesson?.id, extension.id);
  assert.deepEqual(study.act(user, true, { action: "start" }), graduated);
  assert.equal(study.view("another-learner", true).optional, undefined);
  assert.equal(study.view(user, false).optional, undefined);

  const active = study.act(user, true, startOptional);
  assert.equal(active.lesson?.id, extension.id);
  assert.equal(active.lesson?.step.kind, "listen");
  assert.equal(active.lesson?.optional, true);
  assert.equal(active.optional?.nextLesson, null);
  assert.deepEqual(study.act(user, true, startOptional), active);
  study = new StarterStudy(database, optionalCatalog, () => now);
  assert.deepEqual(study.view(user, true), active);
  const advance = (state: StarterStudyState) => study.act(user, true, { action: "advance", ...current(state) });
  const answer = (state: StarterStudyState, value: string) =>
    study.act(user, true, { action: "answer", answer: value, ...current(state) });
  const dictation = advance(advance(active));
  assert.equal(dictation.lesson?.step.kind, "dictation");
  const substitution = advance(answer(dictation, "それはみずですか"));
  const complete = advance(answer(substitution, "それはおちゃですか"));
  assert.equal(complete.lesson?.step.kind, "complete");
  assert.equal(complete.optional?.completed, 1);
  assert.equal(complete.optional?.nextLesson, null);
  assert.equal(complete.completed, graduated.completed);
  assert.equal(complete.total, graduated.total);
});

test("起步核心课和选修课共享北京时间的每日五课上限，续学不受影响", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  const starterLessons = Array.from({ length: 8 }, (_, index) => ({
    ...catalog.starterLessons[0], id: `quota.${index + 1}`, optional: index >= 6 ? true as const : undefined,
  }));
  const course = { ...catalog, starterLessons };
  let date = new Date("2026-12-01T15:59:59.250Z");
  const yesterday = "2026-11-30T15:59:59.999Z";
  const todayStart = "2026-11-30T16:00:00.000Z";
  let study = new StarterStudy(database, course, () => date);
  for (const [index, { id }] of starterLessons.slice(0, 6).entries()) {
    appendLearnerMilestone(database, {
      userId: user, kind: "starter_completed", targetId: id, occurredAt: index < 2 ? yesterday : todayStart,
    });
    if (index < 5) appendLearnerMilestone(database, {
      userId: "core-only", kind: "starter_completed", targetId: id, occurredAt: todayStart,
    });
  }

  const startOptional = { action: "start-optional" } as const;
  let state = study.act(user, true, startOptional);
  assert.equal(state.lesson?.id, "quota.7");
  assert.deepEqual(study.act(user, true, startOptional), state);
  assert.deepEqual(study.act(user, true, { action: "start" }), state);
  const advance = () => { state = study.act(user, true, { action: "advance", ...current(state) }); };
  const answer = (value: string) => {
    state = study.act(user, true, { action: "answer", answer: value, ...current(state) });
  };
  advance();
  advance();
  answer("それはみずですか");
  advance();
  answer("それはおちゃですか");
  advance();
  assert.equal(state.lesson?.step.kind, "complete");
  assert.equal(state.optional?.nextLesson?.id, "quota.8");

  study = new StarterStudy(database, course, () => date);
  assert.throws(() => study.act(user, true, startOptional), { retryAfter: 1 });
  assert.deepEqual(study.view(user, true), state);
  assert.throws(() => study.act("core-only", true, { action: "start" }), { retryAfter: 1 });
  assert.equal(study.act("another-learner", true, { action: "start" }).lesson?.id, "quota.1");

  date = new Date("2026-12-01T16:00:00.000Z");
  assert.equal(study.act(user, true, startOptional).lesson?.id, "quota.8");
  assert.equal(study.act("core-only", true, { action: "start" }).lesson?.id, "quota.6");
});

test("句型替换显示审定的练习提示并接受另一个正确写法", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  const [first, ...later] = catalog.starterLessons;
  const study = new StarterStudy(database, {
    ...catalog,
    starterLessons: [{
      ...first,
      substitutionPractice: {
        prompt: "用本课的判断句问这是不是茶。",
        accepted: [{ text: "これはお茶ですか。", reading: "これはおちゃですか。" }],
      },
    }, ...later],
  }, () => now);
  const step = (state: StarterStudyState, answer?: string) => study.act(user, true, answer === undefined
    ? { action: "advance", ...current(state) }
    : { action: "answer", ...current(state), answer });
  const listen = study.act(user, true, { action: "start" });
  let dictation = advanceToDictation(study, step(listen));
  dictation = step(dictation, "これはおちゃですか");
  assert.equal(dictation.lesson?.step.kind, "dictation");
  const substitution = step(step(dictation, "それはみずですか"));
  assert.deepEqual(substitution.lesson?.step, {
    kind: "substitution", zh: "用本课的判断句问这是不是茶。", incorrect: false,
    sourceSentence: { text: "それは水ですか。", reading: "それはみずですか。" },
  });
  assert.equal(step(substitution, "kore ha ocha desu ka").lesson?.step.kind, "substitution-result");
});

test("新词独立验证读音，错答和续学不泄露答案，答对后才显示写法", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  let study = new StarterStudy(database, catalog, () => now);
  const advance = (state: StarterStudyState) => study.act(user, true, { action: "advance", ...current(state) });
  const submit = (state: StarterStudyState, answer: string, responseMs?: number) =>
    study.act(user, true, { action: "answer", ...current(state), answer, responseMs });
  const read = advance(study.act(user, true, { action: "start" }));
  assert.equal(read.lesson?.step.kind, "read");
  assert.equal(read.lesson.step.resumeAt, "word");
  let word = advance(read);
  for (const answer of ["sore", "これ"]) {
    assert.equal(word.lesson?.step.kind, "word");
    word = advance(submit(word, answer));
  }
  const third = word;
  assert.deepEqual(third.lesson?.step, { kind: "word", prompt: "水", incorrect: false });
  const target = study.currentReportTarget(user, current(third).lessonId, current(third).version);
  assert.equal(target?.step, "word");
  assert.deepEqual(target.targetIds, ["w.水.1"]);
  assert.deepEqual(target.context.step, third.lesson?.step);
  assert.throws(() => advance(third), StarterStudyError);
  const wrong = submit(third, "水", 500);
  assert.deepEqual(wrong.lesson?.step, { ...third.lesson!.step, incorrect: true });
  const wrongContext = study.currentReportTarget(user, current(wrong).lessonId, current(wrong).version)?.context;
  assert.equal(wrongContext?.correct, false);
  assert.match(wrongContext?.materialVersion ?? "", /^[a-f0-9]{64}$/u);
  assert.throws(() => submit(third, "mizu"), StarterStudyError);
  study = new StarterStudy(database, catalog, () => now);
  assert.deepEqual(study.view(user, true), wrong);
  const reread = study.act(user, true, { action: "reread", ...current(wrong) });
  assert.equal(reread.lesson?.step.kind, "read");
  const correct = submit(advance(reread), "mizu", 1200);
  assert.deepEqual(correct.lesson?.step, {
    kind: "word-result", text: "水", reading: "みず", meaning: "水", next: "word", audio: audioUrl("/audio/n5/w-28ddfdc9290cd67d.mp3"),
  });
  assert.deepEqual(new StarterStudy(database, catalog, () => now).view(user, true), correct);
  const attempts = readLearnerEvents(database, user).filter((event): event is LearnerAttemptEvent => event.kind === "attempt" &&
    Boolean(event.evidence && "item" in event.evidence && event.evidence.item === "w.水.1"));
  assert.deepEqual(attempts.map(({ strength, correct, responseMs }) => [strength, correct, responseMs]), [
    ["strong", false, 500], ["strong", true, 1200],
  ]);
  assert.equal(attempts[1]?.contentVersion, createHash("sha256")
    .update(JSON.stringify(["水", "水", "みず"])).digest("hex"));
  assert.deepEqual(attempts.map(({ submission }) => submission), [{ kind: "typed", value: "水" }, undefined]);
  assert.deepEqual(attempts[1]?.evidence, {
    user, item: "w.水.1", dim: "读音", outcome: "pass", evidence: "strong", modality: "typed",
    ts: now.toISOString(), response_ms: 1200,
  });
});

test("旧版继续推进后的起步课沿用已保存步骤，完成的词仍保留强证据", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  const study = new StarterStudy(database, catalog, () => now);
  const listen = study.act(user, true, { action: "start" });
  const read = study.act(user, true, { action: "advance", ...current(listen) });
  const word = study.act(user, true, { action: "advance", ...current(read) });
  assert.equal(word.lesson?.step.kind, "word");
  const passed = study.act(user, true, { action: "answer", ...current(word), answer: "sore" });
  // Old server advances from the persisted read stage without writing a word checkpoint.
  const updateOldStage = database.prepare("UPDATE starter_study_progress SET stage = 'dictation', version = version + 1 WHERE user_id = ?");
  updateOldStage.run(user);
  const reopened = new StarterStudy(database, catalog, () => now);
  assert.equal(reopened.view(user, true).lesson?.step.kind, "dictation");
  assert.equal(reopened.view(user, true).lesson?.version, current(passed).version + 1);
  const reread = reopened.act(user, true, { action: "reread", ...current(reopened.view(user, true)) });
  assert.equal(reread.lesson?.step.kind, "read");
  assert.equal(reread.lesson.step.resumeAt, "dictation");
  assert.equal(readLearnerEvents(database, user).length, 1);
});

test("起步课通过出口测试后开放，先听再读，听写答对后才显示对应汉字", () => {
  const database = openDatabase(":memory:");
  try {
    const firstLine = audioUrl("/audio/n5/s.starter.01.a.mp3");
    let study = new StarterStudy(database, catalog, () => now);
    assert.deepEqual(study.view(user, false), { eligible: false, total: 3, completed: 0, lesson: null, nextLesson: null });
    assert.throws(() => study.act(user, false, { action: "start" }), StarterStudyError);
    assert.equal(study.view(user, true).nextLesson?.id, "starter.01");

    const initial = study.act(user, true, { action: "start" });
    assert.equal(initial.lesson?.id, "starter.01");
    assert.deepEqual(initial.lesson?.step, { kind: "listen", audio: [
      firstLine, audioUrl("/audio/n5/s.starter.01.b.mp3"),
    ] });
    assert.deepEqual(study.act(user, true, { action: "start" }), initial);
    assert.equal(study.view("someone-else", true).lesson, null);

    const reading = study.act(user, true, { action: "advance", ...current(initial) });
    assert.equal(reading.lesson?.step.kind, "read");
    assert.deepEqual(reading.lesson.step.dialogue.map((line) => line.reading), ["それはみずですか。", "これはおちゃです。"]);
    assert.ok(reading.lesson.step.dialogue.every((line) => !("text" in line)));
    assert.ok(!("chineseUsageNotes" in reading.lesson.step));
    const waterAudio = reading.lesson.step.words.find((word) => word.reading === "みず")?.audio;
    assert.ok(waterAudio);
    assert.ok(waterAudio.startsWith("/audio/n5/"));
    assert.equal(waterAudio, audioUrl(waterAudio.split("?")[0]));
    assert.ok(reading.lesson.step.words.every((word) => !("form" in word)));
    assert.ok(reading.lesson.step.patterns.some(({ pattern }) => pattern.includes("です")));

    const dictation = advanceToDictation(study, reading);
    assert.deepEqual(dictation.lesson?.step, { kind: "dictation", audio: firstLine, incorrect: false });
    assert.throws(() => study.act(user, true, { action: "advance", ...current(dictation) }), StarterStudyError);
    const incorrect = study.act(user, true, {
      action: "answer", ...current(dictation), answer: "それは木ですか", responseMs: 1421,
    });
    assert.equal(incorrect.lesson?.version, dictation.lesson!.version + 1);
    assert.deepEqual(incorrect.lesson?.step, { kind: "dictation", audio: firstLine, incorrect: true });
    assert.throws(() => study.act(user, true, {
      action: "answer", ...current(dictation), answer: "a", responseMs: 9999,
    }), StarterStudyError);
    study = new StarterStudy(database, catalog, () => now);
    assert.deepEqual(study.view(user, true), incorrect);

    const correct = study.act(user, true, {
      action: "answer", ...current(incorrect), answer: "ＳＯＲＥ ha mizu desu ka？", responseMs: 0,
    });
    assert.deepEqual(correct.lesson?.step, { kind: "dictation-result", audio: firstLine,
      reading: "それはみずですか。", text: "それは水ですか。", zh: "那是水吗？" });
    const replacement = study.act(user, true, { action: "advance", ...current(correct) });
    const sourceSentence = { text: "それは水ですか。", reading: "それはみずですか。" };
    assert.deepEqual(replacement.lesson?.step, { kind: "substitution", zh: "那是茶吗？", incorrect: false, sourceSentence });
    const wrongReplacement = study.act(user, true, { action: "answer", ...current(replacement), answer: "それはみずですか" });
    assert.deepEqual(wrongReplacement.lesson?.step, { kind: "substitution", zh: "那是茶吗？", incorrect: true, sourceSentence });
    const reread = study.act(user, true, { action: "reread", ...current(wrongReplacement) });
    assert.equal(reread.lesson?.step.kind, "read");
    assert.equal(reread.lesson.step.resumeAt, "substitution");
    study = new StarterStudy(database, catalog, () => now);
    assert.deepEqual(study.view(user, true), reread);
    const resumed = study.act(user, true, { action: "advance", ...current(reread) });
    assert.deepEqual(resumed.lesson?.step, { kind: "substitution", zh: "那是茶吗？", incorrect: false, sourceSentence });
    assert.deepEqual(database.prepare(`
      SELECT kind, submitted_at, correct, response_ms FROM starter_study_answers WHERE user_id = ? ORDER BY version
    `).all(user).map((row) => ({ ...row })), [
      { kind: "dictation", submitted_at: now.toISOString(), correct: 0, response_ms: 1421 },
      { kind: "dictation", submitted_at: now.toISOString(), correct: 1, response_ms: 0 },
      { kind: "substitution", submitted_at: now.toISOString(), correct: 0, response_ms: null },
    ]);
    const events = readLearnerEvents(database, user).filter((event) => event.kind === "attempt" && event.strength === "weak");
    assert.deepEqual(events.map((event) => event.kind === "attempt" && [
      event.attemptId, event.strength, event.correct, event.responseMs,
    ]), [
      [`starter.01:${current(dictation).version}`, "weak", false, 1421],
      [`starter.01:${current(incorrect).version}`, "weak", true, 0],
      [`starter.01:${current(replacement).version}`, "weak", false, null],
    ]);
    for (const [index, event] of events.entries()) {
      assert.equal(event.kind, "attempt");
      assert.equal(event.evidence, null);
      assert.equal(event.occurredAt, now.toISOString());
      assert.equal(event.lessonId, "starter.01");
      assert.equal(event.stage, index === 2 ? "substitution" : "dictation");
      assert.ok(event.stage && event.sentence);
      const materialId = catalog.starterLessons[0][event.stage];
      assert.equal(event.sentence.materialId, materialId);
      assert.match(event.sentence.materialVersion, /^[a-f0-9]{64}$/);
      assert.deepEqual(event.sentence.itemIds, catalog.materials.find((item) => item.id === materialId)?.items);
    }
    assert.deepEqual(events.map((event) => event.kind === "attempt" ? event.submission : null), [
      { kind: "typed", value: "それは木ですか" }, undefined, { kind: "typed", value: "それはみずですか" },
    ]);
    assert.deepEqual(readTodayLearningActivity(database, user, now), {
      date: "2026-12-01", newItems: 4, answers: 7, reviews: 0, intensity: 2,
    });
  } finally {
    database.close();
  }
});

test("起步课听写和替换接受正确汉字及有明确读法的汉字假名混写", () => {
  const database = openDatabase(":memory:");
  try {
    const study = new StarterStudy(database, catalog, () => now);
    const answers = [
      { dictation: "それは 水ですか？", substitution: "それはお茶ですか" },
      { dictation: "としょかんに本があります。", substitution: "部屋にみずがあります" },
      { dictation: "朝は水を飲みます", substitution: "あさはお茶をのみます。" },
    ];

    for (const { dictation, substitution } of answers) {
      const listen = study.act(user, true, { action: "start" });
      const read = study.act(user, true, { action: "advance", ...current(listen) });
      let question = advanceToDictation(study, read);
      if (listen.lesson?.id === "starter.02") {
        question = study.act(user, true, { action: "answer", ...current(question), answer: "図書官に本があります" });
        assert.equal(question.lesson?.step.kind, "dictation");
        assert.equal(question.lesson.step.incorrect, true);
      }

      const dictationResult = study.act(user, true, { action: "answer", ...current(question), answer: dictation });
      assert.equal(dictationResult.lesson?.step.kind, "dictation-result");
      const replacement = study.act(user, true, { action: "advance", ...current(dictationResult) });
      const substitutionResult = study.act(user, true, { action: "answer", ...current(replacement), answer: substitution });
      assert.equal(substitutionResult.lesson?.step.kind, "substitution-result");
      const complete = study.act(user, true, { action: "advance", ...current(substitutionResult) });
      assert.equal(complete.lesson?.step.kind, "complete");
      const notes = complete.lesson.step.chineseUsageNotes;
      assert.ok(notes);
      if (listen.lesson?.id === "starter.01") {
        assert.ok(notes.some(({ form, reading, hint }) => form === "お茶" && reading === "おちゃ" && hint.includes("礼貌前缀")));
      } else if (listen.lesson?.id === "starter.03") {
        assert.ok(notes.some(({ form, hint }) => form === "飲む" && hint.includes("喝水")));
      }
      assert.deepEqual(study.view(user, true), complete);
    }
    const milestones = readLearnerEvents(database, user)
      .filter((event): event is LearnerMilestoneEvent => event.kind !== "attempt");
    assert.deepEqual(milestones.map(({ kind, targetId, occurredAt }) => [kind, targetId, occurredAt]),
      catalog.starterLessons.map(({ id }) => ["starter_completed", id, now.toISOString()]));
  } finally {
    database.close();
  }
});

test("起步课只在听写中忽略额外的标点差异，错答保留原文", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  const study = new StarterStudy(database, catalog, () => now);
  const listen = study.act(user, true, { action: "start" });
  const read = study.act(user, true, { action: "advance", ...current(listen) });
  let state = advanceToDictation(study, read);
  const wrongAnswers = ["「……！？」", "『それは木ですか』……？"];
  for (const answer of wrongAnswers) {
    state = study.act(user, true, { action: "answer", ...current(state), answer });
    assert.equal(state.lesson?.step.kind, "dictation");
    assert.equal(state.lesson.step.incorrect, true);
  }
  const attempts = readLearnerEvents(database, user).filter((event) => event.kind === "attempt" && event.stage === "dictation");
  assert.deepEqual(attempts.map((event) => event.kind === "attempt" && event.submission),
    wrongAnswers.map((value) => ({ kind: "typed", value })));

  state = study.act(user, true, { action: "answer", ...current(state), answer: "「それは(水）ですか」…?!" });
  assert.equal(state.lesson?.step.kind, "dictation-result");
  state = study.act(user, true, { action: "advance", ...current(state) });
  state = study.act(user, true, { action: "answer", ...current(state), answer: "「それはお茶ですか」…?!" });
  assert.equal(state.lesson?.step.kind, "substitution");
  assert.equal(state.lesson.step.incorrect, true);
});

test("起步课听写保留长音和罗马字读音所需的符号", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  const materials = catalog.materials.map((material) => material.id === catalog.starterLessons[0].dictation
    ? { ...material, text: "金曜日は「コーヒー」を飲みます。", reading: "きんようびは「こーひー」をのみます。" }
    : material);
  const study = new StarterStudy(database, { ...catalog, materials }, () => now);
  const listen = study.act(user, true, { action: "start" });
  const read = study.act(user, true, { action: "advance", ...current(listen) });
  let state = advanceToDictation(study, read);
  state = study.act(user, true, { action: "answer", ...current(state), answer: "きんようびはこひをのみます！" });
  assert.equal(state.lesson?.step.kind, "dictation");
  assert.equal(state.lesson.step.incorrect, true);
  state = study.act(user, true, { action: "answer", ...current(state), answer: "「kin'youbi ha ko-hi- wo nomimasu」…!" });
  assert.equal(state.lesson?.step.kind, "dictation-result");
});

test("汉字与假名对齐有歧义时只认可已知的完整写法和读法", () => {
  const database = openDatabase(":memory:");
  try {
    const text = "鳥も桃を食べます。";
    const reading = "とりもももをたべます。";
    const materials = catalog.materials.map((material) => material.id === catalog.starterLessons[0].dictation
      ? { ...material, text, reading }
      : material);
    const study = new StarterStudy(database, { ...catalog, materials }, () => now);
    const listen = study.act(user, true, { action: "start" });
    const read = study.act(user, true, { action: "advance", ...current(listen) });
    const dictation = advanceToDictation(study, read);
    const wrong = study.act(user, true, { action: "answer", ...current(dictation), answer: "とりもも桃を食べます" });
    assert.equal(wrong.lesson?.step.kind, "dictation");
    assert.equal(wrong.lesson.step.incorrect, true);
    const correct = study.act(user, true, { action: "answer", ...current(wrong), answer: text });
    assert.equal(correct.lesson?.step.kind, "dictation-result");
  } finally {
    database.close();
  }
});

test("起步课程的旧作答保留时间戳，升级后可以继续记录用时", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "curve-starter-migration-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, "curve.sqlite");
  const legacy = new DatabaseSync(path);
  const insertAnswer = `
    INSERT INTO starter_study_answers (user_id, lesson_id, version, kind, submitted_at, correct)
    VALUES (?, 'starter.01', ?, 'dictation', ?, 0)
  `;
  try {
    legacy.exec(`
      CREATE TABLE starter_study_progress (
        user_id TEXT NOT NULL, lesson_id TEXT NOT NULL, stage TEXT NOT NULL, version INTEGER NOT NULL,
        PRIMARY KEY (user_id, lesson_id)
      ) STRICT;
      CREATE TABLE starter_study_answers (
        user_id TEXT NOT NULL, lesson_id TEXT NOT NULL, version INTEGER NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('dictation', 'substitution')),
        submitted_at TEXT NOT NULL, correct INTEGER NOT NULL CHECK (correct IN (0, 1)),
        PRIMARY KEY (user_id, lesson_id, version),
        FOREIGN KEY (user_id, lesson_id) REFERENCES starter_study_progress(user_id, lesson_id)
      ) STRICT;
    `);
    legacy.prepare("INSERT INTO starter_study_progress VALUES (?, 'starter.01', 'dictation', 3)").run(user);
    legacy.prepare(insertAnswer).run(user, 2, "2026-12-01T01:19:00.000Z");
  } finally {
    legacy.close();
  }

  const database = openDatabase(path);
  try {
    const reloaded = new StarterStudy(database, catalog, () => now);
    const state = reloaded.view(user, true);
    assert.equal(state.lesson?.version, 3);
    assert.equal(state.lesson?.step.kind, "dictation");
    reloaded.act(user, true, {
      action: "answer", ...current(state), answer: "それはみずですか", responseMs: 3000,
    });
    database.prepare(insertAnswer).run(user, 4, "2026-12-01T01:21:00.000Z");
    assert.deepEqual(database.prepare(`
      SELECT submitted_at, response_ms FROM starter_study_answers WHERE user_id = ? ORDER BY version
    `).all(user).map((row) => ({ ...row })), [
      { submitted_at: "2026-12-01T01:19:00.000Z", response_ms: null },
      { submitted_at: now.toISOString(), response_ms: 3000 },
      { submitted_at: "2026-12-01T01:21:00.000Z", response_ms: null },
    ]);
  } finally {
    database.close();
  }
});

test("重新加载后保留完成记录和学习断点，三节课程只能依次学习", () => {
  const database = openDatabase(":memory:");
  try {
    const repeated = {
      ...catalog,
      starterLessons: catalog.starterLessons.map((lesson) => lesson.id === "starter.03"
        ? { ...lesson, targets: ["w.水.1", ...lesson.targets] } : lesson),
    };
    let study = new StarterStudy(database, repeated);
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
      state = advanceToDictation(study, state);
      const dictationAnswer = lesson.id === "starter.02" ? "Toshokan ni hon ga arimasu." : materials.get(lesson.dictation)!.reading;
      state = study.act(user, true, { action: "answer", ...current(state), answer: dictationAnswer });
      assert.equal(state.lesson?.step.kind, "dictation-result");
      state = study.act(user, true, { action: "advance", ...current(state) });
      study = new StarterStudy(database, repeated);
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

test("起步课按本人完成事件计数和选择下一课，旧断点只用于续学", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  const study = new StarterStudy(database, catalog, () => now);
  database.exec(`
    INSERT INTO starter_study_progress (user_id, lesson_id, stage, version)
    VALUES ('stale', 'starter.01', 'dictation', 2), ('flag-only', 'starter.01', 'complete', 7);
  `);
  for (const [userId, targetId] of [
    ["stale", "starter.01"], ["event-only", "starter.01"], ["event-only", "starter.99"],
  ]) {
    appendLearnerMilestone(database, { userId, kind: "starter_completed", targetId, occurredAt: now.toISOString() });
  }

  for (const userId of ["stale", "event-only"]) {
    const state = study.view(userId, true);
    assert.equal(state.completed, 1);
    assert.equal(state.nextLesson?.id, "starter.02");
    assert.equal(study.act(userId, true, { action: "start" }).lesson?.id, "starter.02");
  }
  const flagOnly = study.view("flag-only", true);
  assert.equal(flagOnly.completed, 0);
  assert.equal(flagOnly.nextLesson?.id, "starter.01");
  const restarted = study.act("flag-only", true, { action: "start" });
  assert.equal(restarted.lesson?.id, "starter.01");
  assert.equal(restarted.lesson?.version, 8);
  assert.equal(restarted.lesson?.step.kind, "listen");
});
