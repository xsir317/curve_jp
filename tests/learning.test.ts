import assert from "node:assert/strict";
import { test } from "node:test";
import { toRomaji } from "wanakana";
import { loadContent } from "../src/content/load.ts";
import { legacyKanaAudioPath } from "../src/content/release-scope.ts";
import { openDatabase } from "../src/server/database.ts";
import { estimatedKanaStepSeconds, type KanaStep } from "../src/server/kana-lesson.ts";
import { appendLearnerAttempt, appendLearnerMilestone, catchUpLearnerEvents, readLearnerEvents, type LearnerMilestoneEvent } from "../src/server/learner-events.ts";
import { LearningCycle } from "../src/server/learning.ts";
import { StarterStudy } from "../src/server/starter-study.ts";
import { openDatabaseWithStudyBridge } from "./fixtures/study-bridge.ts";

type Question = NonNullable<NonNullable<ReturnType<LearningCycle["view"]>["lesson"]>["question"]>;

test("平假名日课先集中介绍，再混排认读和听辨", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  const learner = new LearningCycle(database, loadContent(), () => new Date("2026-11-30T01:00:00.000Z"));
  learner.start("grouped-kana-new", 4);
  const stored = database.prepare("SELECT steps_json FROM learning_sessions").get();
  assert.ok(stored && typeof stored.steps_json === "string");
  const steps = JSON.parse(stored.steps_json) as { kind: string; item?: string }[];
  const firstQuestion = steps.findIndex(({ kind }) => kind !== "learn");
  assert.ok(firstQuestion >= 3);
  const cards = steps.slice(0, firstQuestion);
  const questions = steps.slice(firstQuestion, firstQuestion * 3);
  assert.equal(questions.length, cards.length * 2);
  assert.notEqual(questions[0].item, cards.at(-1)?.item);
  for (const { item } of cards) {
    assert.deepEqual(questions.filter((step) => step.item === item).map(({ kind }) => kind), ["listen", "read"]);
  }
});

test("假名复习先看一组再做题，次日补独立检查且回顾后的答案记为弱证据", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  const catalog = loadContent();
  let now = new Date("2026-11-30T01:00:00.000Z");
  const user = "grouped-kana-review";
  const learner = new LearningCycle(database, catalog, () => now, "published");
  seedKanaReviews(database, user, catalog);
  let state = learner.start(user, 5);
  const sessionId = state.lesson?.id;
  assert.ok(sessionId);
  const countSelected = () => database.prepare("SELECT steps_json FROM learning_sessions WHERE id = ?").get(sessionId)!.steps_json;
  const initial = JSON.parse(String(countSelected())) as { kind: string; item?: string; kana: string }[];
  const firstQuestion = initial.findIndex(({ kind }) => kind !== "learn");
  assert.ok(firstQuestion >= 3);
  assert.equal(state.lesson?.question?.reviewPreview, true);
  assert.equal(state.newItems, 0);
  for (const step of initial) {
    const current = state.lesson?.question;
    assert.ok(current);
    state = learner.answer(user, 5, current.id, step.kind === "learn" ? "" : step.kana, 500).state;
  }
  assert.equal(state.lesson?.question, null);
  const firstDayChecks = readLearnerEvents(database, user).filter((event) =>
    event.kind === "attempt" && event.occurredAt === now.toISOString());
  assert.equal(firstDayChecks.length, initial.filter(({ kind }) => kind !== "learn").length);
  assert.ok(firstDayChecks.every((event) => event.kind === "attempt" && event.strength === "weak"));

  now = new Date("2026-12-01T01:00:00.000Z");
  const following = learner.start(user, 5);
  const pending = following.lesson?.question;
  assert.ok(pending?.kind === "read" || pending?.kind === "listen");
  const stored = database.prepare("SELECT steps_json FROM learning_sessions WHERE id = ?").get(following.lesson!.id)!;
  const nextSteps = JSON.parse(String(stored.steps_json)) as (typeof initial[number] & { independentReview?: true })[];
  const [check, ...rest] = nextSteps;
  assert.ok(initial.some(({ kind, item }) => kind === "learn" && item === check.item));
  assert.ok(!rest.some(({ item }) => item === check.item));
  const pendingKinds = new Set(initial.filter(({ kind }) => kind === "read" || kind === "listen")
    .map(({ item, kind }) => `${item}:${kind}`));
  assert.ok(nextSteps.every(({ item, kind, independentReview }) => !pendingKinds.has(`${item}:${kind}`) || independentReview));
  assert.ok(nextSteps.filter(({ independentReview }) => independentReview).length <= 4);
  const resumed = new LearningCycle(database, catalog, () => now, "published").start(user, 5);
  assert.equal(resumed.lesson?.question?.id, pending.id);
  learner.answer(user, 5, pending.id, check.kana, 500);
  const checkEvent = readLearnerEvents(database, user).find((event) => event.kind === "attempt" && event.attemptId === pending.id);
  assert.ok(checkEvent?.kind === "attempt");
  assert.equal(checkEvent.strength, "strong");
});

test("通过出口即停止排平假名，保留旧课次和作答并开放起步课", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  let now = new Date("2026-12-01T01:00:00Z");
  const clock = () => now;
  const catalog = loadContent();
  const learner = new LearningCycle(database, catalog, clock, "trial");
  const starter = new StarterStudy(database, catalog, clock);
  const user = "kana-graduate";
  const learn = learner.start(user, 1).lesson?.question;
  assert.equal(learn?.kind, "learn");
  const read = learner.answer(user, 1, learn.id, "", 500).state.lesson?.question;
  assert.equal(read?.kind, "read");
  const listen = learner.answer(user, 1, read.id, "a", 500).state.lesson?.question;
  assert.equal(listen?.kind, "listen");
  assert.equal(learner.answer(user, 1, listen.id, "あ", 500).feedback?.correct, true);

  now = new Date("2026-12-02T01:00:00Z");
  assert.ok(learner.view(user, 1).due > 0);
  assert.ok(learner.learningOverview(user).n5.nextDue);
  assert.equal(starter.view(user, true).lesson, null);
  const pending = learner.start(user, 1).lesson?.question;
  assert.ok(pending);
  const sessionsBefore = database.prepare("SELECT count(*) AS total FROM learning_sessions WHERE user_id = ?").get(user)?.total;

  appendLearnerMilestone(database, {
    userId: user, kind: "exit_passed", targetId: "successful-exit", occurredAt: now.toISOString(),
  });
  assert.equal(starter.view(user, true).lesson, null);
  for (const cycle of [learner, new LearningCycle(database, catalog, clock, "published")]) {
    const state = cycle.view(user, 1);
    assert.equal(state.progress.kanaGraduated, true);
    assert.equal(state.progress.exitPassed, true);
    assert.equal(state.progress.recognitionVerified, 1);
    assert.equal(state.progress.listeningVerified, 1);
    assert.equal(state.progress.nextDue, null);
    assert.equal(state.due, 0);
    assert.equal(state.newItems, 0);
    assert.equal(state.lesson, null);
    assert.equal(cycle.learningOverview(user).n5.nextDue, null);
    assert.equal(cycle.start(user, 1).lesson, null);
  }
  assert.throws(() => learner.answer(user, 1, pending.id, "a", 500), /入门已完成/);
  assert.equal(learner.answer(user, 1, read.id, "a", 500).feedback?.correct, true);
  assert.equal(database.prepare("SELECT count(*) AS total FROM learning_sessions WHERE user_id = ?").get(user)?.total, sessionsBefore);

  assert.equal(starter.act(user, learner.hasPassedExit(user), { action: "start" }).lesson?.step.kind, "listen");
  now = new Date("2027-12-01T01:00:00Z");
  assert.equal(learner.view(user, 1).due, 0);
  assert.equal(starter.view(user, true).lesson?.step.kind, "listen");
  assert.ok(learner.view("another-learner", 1).newItems > 0);
});

test("已恢复的起步课完成记录不代替本人的平假名出口通过记录", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  const now = new Date("2026-12-01T01:00:00Z");
  const learner = new LearningCycle(database, loadContent(), () => now, "published");
  const user = "recovered-starter";
  const occurredAt = now.toISOString();
  appendLearnerMilestone(database, { userId: user, kind: "starter_completed", targetId: "starter.01", occurredAt });
  assert.equal(learner.view(user, 1).progress.kanaGraduated, false);

  appendLearnerMilestone(database, { userId: user, kind: "exit_passed", targetId: "old-exit", occurredAt });
  assert.equal(learner.start(user, 1).progress.kanaGraduated, true);
  assert.equal(database.prepare("SELECT count(*) AS total FROM learning_sessions").get()?.total, 0);
});

test("每日活动记录实际作答日期，进度区分初练和掌握", () => {
  const database = openDatabase(":memory:");
  try {
    let now = new Date("2026-11-30T15:59:59.000Z");
    const learner = new LearningCycle(database, loadContent(), () => now);
    const user = "midnight-learner";
    const learn = learner.start(user, 1).lesson?.question;
    assert.equal(learn?.kind, "learn");
    const read = learner.answer(user, 1, learn.id, "", 500).state.lesson?.question;
    assert.equal(read?.kind, "read");
    assert.equal(learner.todayActivity(user).answers, 0);

    now = new Date("2026-11-30T16:00:01.000Z");
    const listen = learner.answer(user, 1, read.id, "a", 500).state.lesson?.question;
    assert.equal(listen?.kind, "listen");
    learner.answer(user, 1, read.id, "a", 500);
    const afterRead = learner.learningOverview(user);
    assert.equal(afterRead.activity.today.date, "2026-12-01");
    assert.equal(afterRead.activity.today.newItems, 1);
    assert.equal(afterRead.activity.today.answers, 1);
    assert.equal(afterRead.activity.days.at(-2)?.answers, 0);
    assert.equal(afterRead.n5.learning, 1);
    assert.equal(afterRead.n5.mastered, 0);

    learner.answer(user, 1, listen.id, "あ", 500);
    const afterListen = learner.learningOverview(user);
    assert.equal(afterListen.activity.today.newItems, 1);
    assert.equal(afterListen.activity.today.answers, 2);
    assert.equal(afterListen.n5.mastered, 1);
    assert.ok(afterListen.n5.nextDue);
    assert.equal(learner.learningOverview("other-user").n5.mastered, 0);
  } finally {
    database.close();
  }
});

test("平假名课可继续，答案只由服务器判定，下一次到期可以复习", () => {
  const database = openDatabase(":memory:");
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
    const hiragana = catalog.knowledgePoints.filter((item) => item.type === "kana")
      .filter(({ form }) => /^[ぁ-ゖ]$/u.test(form));
    const known = new Map(hiragana.map(({ form, reading }) => [form, reading]));
    const kanaByAudio = new Map(hiragana.flatMap(({ form, audio }) => audio ? [[legacyKanaAudioPath(audio), form] as const] : []));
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
        const asset = learner.audioFile(user, step.id);
        assert.ok(asset);
        const answer = kanaByAudio.get(legacyKanaAudioPath(asset));
        assert.ok(answer);
        value = answer;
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
    assert.equal(review?.kind, "learn");
    assert.ok(review.reviewPreview);
  } finally {
    database.close();
  }
});

for (const { name, forms, includeContrast, expectedWord } of [
  { name: "与辨音重合时只出辨音", forms: ["そこ"], includeContrast: true },
  { name: "两个辨音选项都从拼读题池排除", forms: ["そこ", "倉庫", "会う"], includeContrast: true, expectedWord: "あう" },
  { name: "没有可用的辨音时照常安排拼读", forms: ["そこ"], includeContrast: false, expectedWord: "そこ" },
]) {
  test(`平假名日课${name}`, () => {
    const database = openDatabase(":memory:");
    try {
      const catalog = loadContent();
      const learner = new LearningCycle(database, {
        ...catalog,
        knowledgePoints: catalog.knowledgePoints.filter(item => item.type === "kana" && [..."あうこそ"].includes(item.form)),
        vocabularySkeleton: catalog.vocabularySkeleton.filter(({ form }) => forms.includes(form)),
        kanaDiscrimination: catalog.kanaDiscrimination.filter(({ id }) => includeContrast && id === "kd.vowel_length.04"),
      });
      const user = "practice-learner";
      const state = learner.start(user, 5);
      assert.equal(state.newItems, 4);
      const saved = database.prepare("SELECT steps_json FROM learning_sessions WHERE user_id = ?").get(user)?.steps_json;
      assert.ok(typeof saved === "string");
      const steps = JSON.parse(saved) as { kind: string; kana: string; options?: string[]; audioRef?: unknown }[];
      assert.ok(steps.every((step) => !("asset" in step) && !("trialAsset" in step)));
      const practice = steps.filter(({ kind }) => kind === "word" || kind === "contrast");
      assert.deepEqual(practice.map(({ kind }) => kind), [
        ...(expectedWord ? ["word"] : []),
        ...(includeContrast ? ["contrast"] : []),
      ]);
      assert.equal(practice.find(({ kind }) => kind === "word")?.kana, expectedWord);
      const contrast = practice.find(({ kind }) => kind === "contrast");
      assert.deepEqual(contrast?.options, includeContrast ? ["そこ", "そうこ"] : undefined);
      if (contrast) assert.deepEqual(contrast.audioRef, {
        kind: "contrast", pairId: "kd.vowel_length.04", optionKana: contrast.kana,
      });
    } finally {
      database.close();
    }
  });
}

test("首次练习促音时先单独讲解，再用同一组词听辨，答对后记录完成", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  let now = new Date("2026-12-01T01:00:00Z");
  const catalog = loadContent();
  const subset = {
    ...catalog,
    knowledgePoints: catalog.knowledgePoints.filter(({ id }) => ["k.か", "k.さ"].includes(id)),
    vocabularySkeleton: catalog.vocabularySkeleton.filter(({ form }) => ["坂", "作家"].includes(form)),
    kanaDiscrimination: catalog.kanaDiscrimination.filter(({ id }) => id === "kd.gemination.01"),
  };
  const user = "sokuon-learner";
  let learner = new LearningCycle(database, subset, () => now, "trial");
  assert.equal(learner.view(user, 1).newItems, 1);
  assert.equal(learner.view(user, 3).newItems, 3);
  let state = learner.start(user, 3);
  assert.equal(state.progress.total, 2);
  const saved = database.prepare("SELECT steps_json FROM learning_sessions WHERE user_id = ?").get(user)?.steps_json;
  const steps = JSON.parse(String(saved)) as KanaStep[];
  assert.deepEqual(steps.slice(0, 2).map(({ kind, kana }) => [kind, kana]), [["learn", "か"], ["learn", "さ"]]);
  for (const { kind, kana } of steps.slice(0, 6)) {
    const question = state.lesson?.question;
    assert.ok(question);
    assert.equal(question.kind, kind);
    state = learner.answer(user, 3, question.id, kind === "learn" ? "" : kana, 500).state;
  }

  const lesson = state.lesson?.question;
  assert.equal(lesson?.kind, "learn");
  assert.equal(lesson.prompt, "っ");
  assert.equal(lesson.audio, undefined);
  assert.equal(lesson.sokuon?.id, "c.促音");
  assert.deepEqual(lesson.sokuon.examples, [
    { kana: "さか", text: "坂", meaning: "坡道", audio: "/audio/kana/cosyvoice-kd.gemination.01.1.mp3" },
    { kana: "さっか", text: "作家", meaning: "作家", audio: "/audio/kana/cosyvoice-kd.gemination.01.2.mp3" },
  ]);
  learner = new LearningCycle(database, subset, () => now, "trial");
  assert.deepEqual(learner.start(user, 3).lesson?.question, lesson);
  const question = learner.answer(user, 3, lesson.id, "", 500).state.lesson?.question;
  assert.equal(question?.kind, "contrast");
  assert.deepEqual(question.options, ["さか", "さっか"]);
  assert.equal(question.prompt, undefined);
  assert.equal(question.sokuon, undefined);
  assert.equal(learner.audioFile("other-user", question.id), null);
  const sound = learner.audioFile(user, question.id);
  const target = lesson.sokuon?.examples.find(({ audio }) => audio === `/${sound}`)?.kana;
  assert.ok(target);

  const chosen = target === "さか" ? "さっか" : "さか";
  const wrong = learner.answer(user, 3, question.id, chosen, 500);
  assert.equal(wrong.feedback?.correct, false);
  const recorded = readLearnerEvents(database, user).find((event) => event.kind === "attempt" && event.attemptId === question.id);
  assert.ok(recorded?.kind === "attempt");
  assert.deepEqual(recorded.submission, { kind: "choice", value: chosen });
  const retry = wrong.state.lesson?.question;
  assert.equal(retry?.kind, "contrast");
  assert.notEqual(retry.id, question.id);
  const correct = learner.answer(user, 3, retry.id, target, 500);
  assert.equal(correct.feedback?.correct, true);
  assert.equal(correct.state.lesson?.question, null);
  assert.deepEqual(JSON.parse(String(database.prepare("SELECT evidence_json FROM learning_answers WHERE question_id = ?")
    .get(retry.id)?.evidence_json)), { kind: "concept_read", concept: "c.促音", user, ts: now.toISOString() });
  assert.equal(learner.todayActivity(user).newItems, 3);

  now = new Date("2026-12-02T01:00:00Z");
  assert.equal(learner.view(user, 3).newItems, 0);
});

test("は和へ的学习卡区分单字读音和助词读音，例句音频只属于该学习卡", () => {
  const catalog = loadContent();
  const clock = () => new Date("2026-12-01T01:00:00.000Z");

  for (const { kana, isolated, particle, exampleId, exampleReading } of [
    { kana: "は", isolated: "ha", particle: "wa", exampleId: "s.n5.w.001", exampleReading: "watashi wa gakusei desu" },
    { kana: "へ", isolated: "he", particle: "e", exampleId: "s.n5.w.005", exampleReading: "tomodachi to gakkou e ikimasu" },
  ]) {
    const database = openDatabase(":memory:");
    try {
      const audio = `audio/n5/${exampleId}.mp3`;
      const singleKanaCatalog = {
        ...catalog,
        knowledgePoints: catalog.knowledgePoints.filter(({ id }) => id === `k.${kana}`),
        materials: catalog.materials.map((material) => material.id === exampleId ? { ...material, audio } : material),
      };
      const user = `particle-${kana}`;
      const learner = new LearningCycle(database, singleKanaCatalog, clock, "trial");
      const learn = learner.start(user, 1).lesson?.question;
      assert.equal(learn?.kind, "learn");
      assert.equal(learn.readingFocus?.isolatedReading, isolated);
      assert.equal(learn.readingFocus.particleReading, particle);
      assert.equal(learn.readingFocus.example?.romaji, exampleReading);
      assert.equal(learn.readingFocus.example.audio, `/api/study/audio/${learn.id}?example=particle`);
      assert.equal(learner.audioFile(user, learn.id, "particle"), audio);
      assert.notEqual(learner.audioFile(user, learn.id), audio);
      assert.equal(learner.audioFile("other-user", learn.id, "particle"), null);

      const legacyAsset = `audio/kana/u${kana.codePointAt(0)?.toString(16)}.mp3`;
      const savedLesson = database.prepare("SELECT steps_json FROM learning_sessions WHERE user_id = ?").get(user);
      const savedStepsJson = savedLesson?.steps_json;
      assert.ok(typeof savedStepsJson === "string");
      const savedSteps = JSON.parse(savedStepsJson);
      savedSteps[0].asset = legacyAsset;
      delete savedSteps[0].trialAsset;
      delete savedSteps[0].audioRef;
      database.prepare("UPDATE learning_sessions SET steps_json = ? WHERE user_id = ?").run(JSON.stringify(savedSteps), user);
      const resumed = new LearningCycle(database, singleKanaCatalog, clock, "trial");
      assert.deepEqual(resumed.view(user, 1).lesson?.question, learn);
      const trialAsset = kana === "へ" ? "audio/kana/cosyvoice-u3078-r3.mp3" : "audio/kana/cosyvoice-u306f.mp3";
      assert.equal(resumed.audioFile(user, learn.id), trialAsset);
      assert.equal(resumed.audioFile(user, learn.id, "particle"), audio);

      const read = learner.answer(user, 1, learn.id, "", 500).state.lesson?.question;
      assert.equal(read?.kind, "read");
      assert.equal(read.readingFocus, undefined);
      assert.equal(learner.audioFile(user, read.id, "particle"), null);
      assert.equal(learner.audioFile(user, learn.id, "particle"), audio);

      const result = learner.answer(user, 1, read.id, particle, 500);
      assert.equal(result.feedback?.correct, false);
      assert.equal(result.feedback.answer, isolated);
      assert.equal(result.feedback.readingFocus?.particleReading, particle);
      assert.equal(result.feedback.readingFocus.example?.audio, undefined);

      const listen = result.state.lesson?.question;
      assert.equal(listen?.kind, "listen");
      assert.equal(listen.prompt, undefined);
      assert.equal(listen.readingFocus, undefined);
      assert.equal(learner.audioFile(user, listen.id, "particle"), null);

      const listening = learner.answer(user, 1, listen.id, kana, 500);
      assert.equal(listening.feedback?.correct, true);
      const retry = listening.state.lesson?.question;
      assert.equal(retry?.kind, "read");
      assert.equal(learner.answer(user, 1, retry.id, isolated, 500).feedback?.correct, true);
    } finally {
      database.close();
    }
  }
});

test("平假名课只保存音频引用，应用启动时独立选择试用或已发布内容", () => {
  const database = openDatabase(":memory:");
  const previousScope = process.env.CURVE_CONTENT_SCOPE;
  try {
    process.env.CURVE_CONTENT_SCOPE = "trial";
    const catalog = loadContent();
    const subset = {
      ...catalog,
      knowledgePoints: catalog.knowledgePoints.filter(({ id }) => id === "k.は"),
    };
    const learner = new LearningCycle(database, subset);
    const user = "release-audio-compatibility";
    const initial = learner.start(user, 1);
    assert.ok(initial.lesson?.question);
    const question = initial.lesson.question;
    const persisted = database.prepare("SELECT steps_json FROM learning_sessions WHERE user_id = ?").get(user);
    assert.ok(typeof persisted?.steps_json === "string");
    const [step] = JSON.parse(persisted.steps_json);
    assert.deepEqual(step.audioRef, { kind: "kana", itemId: "k.は" });
    assert.equal(step.asset, undefined);
    assert.equal(step.trialAsset, undefined);
    assert.equal(learner.audioFile(user, question.id), "audio/kana/cosyvoice-u306f.mp3");
    assert.ok(learner.audioFile(user, question.id, "particle"));
    assert.equal(initial.starterEnabled, true);

    process.env.CURVE_CONTENT_SCOPE = "published";
    const publishedLearner = new LearningCycle(database, subset);
    const released = publishedLearner.view(user, 1);
    assert.equal(released.starterEnabled, false);
    assert.equal(released.lesson?.question?.readingFocus, undefined);
    assert.equal(publishedLearner.audioFile(user, question.id), "audio/kana/u306f.mp3");
    assert.equal(publishedLearner.audioFile(user, question.id, "particle"), null);
    assert.equal(learner.audioFile(user, question.id), "audio/kana/cosyvoice-u306f.mp3");

    const steps = JSON.parse(persisted.steps_json);
    delete steps[0].audioRef;
    steps[0].asset = "audio/kana/unpublished-clip.mp3";
    database.prepare("UPDATE learning_sessions SET steps_json = ? WHERE user_id = ?").run(JSON.stringify(steps), user);
    assert.equal(publishedLearner.audioFile(user, question.id), null);
  } finally {
    if (previousScope === undefined) delete process.env.CURVE_CONTENT_SCOPE;
    else process.env.CURVE_CONTENT_SCOPE = previousScope;
    database.close();
  }
});

test("修订单音在新引用和仅含旧路径的课次中都播放新版", () => {
  const database = openDatabase(":memory:");
  try {
    const catalog = loadContent();
    for (const [form, codepoint, version] of [["え", "3048", 2], ["お", "304a", 2], ["へ", "3078", 3]]) {
      const user = `legacy-${form}`;
      const subset = {
        ...catalog, knowledgePoints: catalog.knowledgePoints.filter(({ id }) => id === `k.${form}`),
      };
      const learner = new LearningCycle(database, subset, undefined, "trial");
      const publishedLearner = new LearningCycle(database, subset, undefined, "published");
      const legacy = `audio/kana/u${codepoint}.mp3`;
      const initial = learner.start(user, 1);
      assert.ok(initial.lesson?.question);
      const questionId = initial.lesson.question.id;
      const persisted = database.prepare("SELECT steps_json FROM learning_sessions WHERE user_id = ?").get(user);
      assert.ok(typeof persisted?.steps_json === "string");
      const steps = JSON.parse(persisted.steps_json);
      const revised = `audio/kana/cosyvoice-u${codepoint}-r${version}.mp3`;
      assert.deepEqual(steps[0].audioRef, { kind: "kana", itemId: `k.${form}` });
      assert.equal(steps[0].asset, undefined);
      assert.equal(steps[0].trialAsset, undefined);
      assert.equal(learner.audioFile(user, questionId), revised);

      delete steps[0].audioRef;
      steps[0].asset = legacy;
      database.prepare("UPDATE learning_sessions SET steps_json = ? WHERE user_id = ?").run(JSON.stringify(steps), user);
      assert.equal(learner.audioFile(user, questionId), revised);
      assert.equal(publishedLearner.audioFile(user, questionId), legacy);
    }
  } finally {
    database.close();
  }
});

test("已发布范围保留普通促音辨音，扩展讲解由试用范围单独提供", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  const catalog = loadContent();
  const user = "published-gemination";
  const learner = new LearningCycle(database, {
    ...catalog,
    knowledgePoints: catalog.knowledgePoints.filter(({ id }) => id === "k.さ" || id === "k.か"),
    kanaDiscrimination: catalog.kanaDiscrimination.filter(({ id }) => id === "kd.gemination.01"),
  }, undefined, "published");

  assert.equal(learner.start(user, 3).starterEnabled, false);
  const row = database.prepare("SELECT steps_json FROM learning_sessions WHERE user_id = ?").get(user);
  assert.ok(typeof row?.steps_json === "string");
  const steps = JSON.parse(row.steps_json);
  assert.equal(steps.some((step: { sokuonPair?: string }) => step.sokuonPair), false);
  assert.deepEqual(steps.find((step: { kind: string }) => step.kind === "contrast")?.options, ["さか", "さっか"]);
});

test("首发课次在试用续学中统一播放当前的单音和辨音录音", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  const catalog = loadContent();
  const clock = () => new Date("2026-12-01T01:00:00Z");
  const learner = new LearningCycle(database, catalog, clock, "trial");
  const publishedLearner = new LearningCycle(database, catalog, clock, "published");
  const user = "legacy-audio-learner";
  const cases = [
    { id: "old-learn", kind: "learn", kana: "あ", item: "k.あ", file: "u3042.mp3", current: "cosyvoice-u3042.mp3", answer: "" },
    { id: "old-read", kind: "read", kana: "い", item: "k.い", file: "u3044.mp3", current: "cosyvoice-u3044.mp3", answer: "e" },
    { id: "old-listen", kind: "listen", kana: "う", item: "k.う", file: "u3046.mp3", current: "cosyvoice-u3046.mp3", answer: "う" },
    {
      id: "old-length", kind: "contrast", kana: "おじいさん", options: ["おじさん", "おじいさん"],
      file: "kd.vowel_length.02.2.mp3", current: "cosyvoice-kd.vowel_length.02.2.mp3", answer: "おじいさん",
    },
    {
      id: "old-voicing", kind: "contrast", kana: "ぎ", options: ["き", "ぎ"],
      file: "u304e.mp3", current: "cosyvoice-u304e-r2.mp3", answer: "ぎ",
    },
  ] as const;
  const steps = cases.map(({ file, current, answer, ...step }) => ({ ...step, asset: `audio/kana/${file}` }));
  database.prepare(`
    INSERT INTO learning_sessions (id, user_id, day, mode, steps_json, step_count) VALUES (?, ?, ?, 'daily', ?, ?)
  `).run("old-day", user, "2026-11-30", JSON.stringify(steps), steps.length);
  assert.equal(learner.audioFile(user, cases[1].id), null);
  for (const { id, kind, file, current, answer } of cases) {
    assert.equal(publishedLearner.audioFile(user, id), `audio/kana/${file}`, id);
    assert.equal(learner.view(user, 1).lesson?.question?.id, id);
    assert.equal(learner.audioFile("other-user", id), null);
    assert.equal(learner.audioFile(user, id), `audio/kana/${current}`, id);
    const result = learner.answer(user, 1, id, answer, 600);
    if (kind === "read") {
      assert.equal(result.feedback?.correct, false);
      assert.equal(result.feedback?.audio, `/api/study/audio/${id}`);
      assert.equal(learner.audioFile(user, id), `audio/kana/${current}`);
    }
  }
  const retry = learner.view(user, 1).lesson?.question;
  assert.equal(retry?.kind, "read");
  assert.equal(learner.audioFile(user, retry.id), "audio/kana/cosyvoice-u3044.mp3");
});

test("日课用去当天预算后，同一天到期的卡片可以主动加练", () => {
  const database = openDatabase(":memory:");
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
    assert.deepEqual(state.kanaBudget, { remainingSeconds: 10, exhausted: true, extraReviewAvailable: false });
    assert.ok(state.progress.nextDue);
    now = new Date(Date.parse(state.progress.nextDue) + 1_000);
    assert.ok(learner.view(user, 1).due > 0);
    const stopped = learner.start(user, 1);
    assert.equal(stopped.lesson?.id, initial.lesson?.id);
    assert.equal(stopped.lesson?.question, null);
    assert.equal(stopped.kanaBudget?.extraReviewAvailable, true);
    const review = learner.start(user, 1, "extra-review");
    assert.equal(review.day, initial.day);
    assert.notEqual(review.lesson?.id, initial.lesson?.id);
    assert.equal(review.lesson?.question?.kind, "learn");
    assert.ok(review.lesson.question.reviewPreview);
    assert.equal(review.newItems, 0);
    assert.equal(review.kanaBudget?.extraReviewAvailable, false);
  } finally {
    database.close();
  }
});

function seedKanaReviews(database: ReturnType<typeof openDatabase>, user: string, catalog: ReturnType<typeof loadContent>) {
  const earlier = "2026-10-01T01:00:00.000Z";
  for (const item of catalog.knowledgePoints) {
    if (item.type !== "kana" || !/^[ぁ-ゖ]$/u.test(item.form)) continue;
    for (const dim of ["认读", "听辨"] as const) {
      appendLearnerAttempt(database, {
        userId: user, source: "kana", attemptId: `${item.id}:${dim}`, occurredAt: earlier,
        responseMs: 500, correct: true, evidence: {
          user, item: item.id, dim, outcome: "pass", evidence: "strong", modality: "typed", ts: earlier,
        },
      });
    }
  }
}

function recordCompletedReviewPlan(database: ReturnType<typeof openDatabase>, user: string, day: string,
  count: number, script: "hiragana" | "katakana" = "hiragana") {
  const steps = Array.from({ length: count }, (_, index) => ({ id: `prior-${index}`, kind: "read", kana: "あ", due: true }));
  database.prepare(`
    INSERT INTO learning_sessions (id, user_id, day, mode, steps_json, cursor, step_count, kana_script)
    VALUES (?, ?, ?, 'daily', ?, ?, ?, ?)
  `).run(`prior-${user}-${script}`, user, day, JSON.stringify(steps), steps.length, steps.length, script);
}

test("普通复习使用剩余时间，耗尽后每次主动加练至多安排五分钟的到期题", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  const now = new Date("2026-11-30T01:00:00.000Z");
  const catalog = loadContent();
  const user = "shared-kana-budget";
  const learner = new LearningCycle(database, catalog, () => now);
  seedKanaReviews(database, user, catalog);
  recordCompletedReviewPlan(database, user, "2026-11-30", 2);
  recordCompletedReviewPlan(database, user, "2026-11-30", 24, "katakana");

  assert.deepEqual(learner.view(user, 7).kanaBudget, { remainingSeconds: 30, exhausted: false, extraReviewAvailable: false });
  assert.equal(learner.start(user, 7, "extra-review").lesson?.question, null);
  let state = learner.start(user, 7);
  assert.equal(state.lesson?.total, 2);
  assert.equal(state.kanaBudget?.remainingSeconds, 3);
  assert.equal(state.lesson?.question?.reviewPreview, true);
  while (state.lesson?.question) {
    state = learner.answer(user, 7, state.lesson.question.id, "", 500).state;
  }

  assert.equal(state.kanaBudget?.extraReviewAvailable, true);
  assert.equal(learner.start(user, 7).lesson?.question, null);
  const extra = learner.start(user, 7, "extra-review");
  assert.equal(extra.lesson?.mode, "daily");
  const saved = database.prepare("SELECT steps_json FROM learning_sessions WHERE id = ?").get(extra.lesson.id)?.steps_json;
  const steps = JSON.parse(String(saved)) as KanaStep[];
  assert.equal(steps[0].reviewPreview, true);
  assert.ok(steps.reduce((sum, step) => sum + estimatedKanaStepSeconds(step), 0) <= 300);
});

test("只计入旧日课当天答过的题，跨日仍续做原课次", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  let now = new Date("2026-11-30T15:59:59.000Z");
  const user = "overnight-kana-plan";
  const learner = new LearningCycle(database, loadContent(), () => now);
  const yesterday = learner.start(user, 1);
  assert.equal(yesterday.kanaBudget?.remainingSeconds, 10);
  assert.ok(yesterday.lesson?.question);
  const learned = learner.answer(user, 1, yesterday.lesson.question.id, "", 400).state;
  assert.ok(learned.lesson?.question);

  now = new Date("2026-11-30T16:00:00.000Z");
  const resumed = learner.start(user, 1);
  assert.equal(resumed.lesson?.id, yesterday.lesson?.id);
  assert.equal(resumed.kanaBudget?.remainingSeconds, 60);
  const read = learner.answer(user, 1, learned.lesson.question.id, "a", 500).state;
  assert.equal(read.kanaBudget?.remainingSeconds, 45);
  assert.ok(read.lesson?.question);
  const finished = learner.answer(user, 1, read.lesson.question.id, "あ", 500).state;
  assert.equal(finished.kanaBudget?.remainingSeconds, 30);
});

test("当天没有普通预算时仍可开考，跨日后仍能做完原来的二十题", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  let now = new Date("2026-11-30T15:59:59.000Z");
  const catalog = loadContent();
  const user = "exit-after-budget";
  const learner = new LearningCycle(database, catalog, () => now);
  seedKanaReviews(database, user, catalog);
  recordCompletedReviewPlan(database, user, "2026-11-30", 4);

  assert.equal(learner.view(user, 1).kanaBudget?.exhausted, true);
  let state = learner.start(user, 1, "exit");
  const testId = state.lesson?.id;
  assert.equal(state.lesson?.total, 20);
  assert.equal(state.kanaBudget?.extraReviewAvailable, false);
  for (let index = 0; index < 20; index++) {
    if (index === 1) {
      now = new Date("2026-11-30T16:00:00.000Z");
      state = learner.start(user, 1, "extra-review");
      assert.equal(state.lesson?.id, testId);
      assert.equal(state.lesson?.position, 2);
      assert.equal(state.kanaBudget?.remainingSeconds, 60);
    }
    const question = state.lesson?.question;
    assert.ok(question?.prompt);
    state = learner.answer(user, 1, question.id, question.prompt, 500).state;
    if (index === 1) assert.equal(state.kanaBudget?.remainingSeconds, 45);
    if (index === 4) assert.equal(state.kanaBudget?.exhausted, true);
  }
  assert.deepEqual(state.exitResult, { correct: 20, total: 20, averageMs: 500, passed: true });
  assert.equal(state.kanaBudget?.extraReviewAvailable, false);
  assert.equal(state.starterEnabled, true);
});

test("平假名两个维度曾答对即可参加出口测试，20 题对 18 题通过，用时只记录", () => {
  const database = openDatabase(":memory:");
  try {
    const now = new Date("2026-11-30T01:00:00.000Z");
    const catalog = loadContent();
    const learner = new LearningCycle(database, catalog, () => now);
    const user = "exit-test";
    assert.throws(() => learner.start(user, 5, "exit"), /阶段测试/);
    const daily = learner.start(user, 5).lesson;
    assert.ok(daily);

    const insertEvidence = database.prepare(`
      INSERT INTO learner_event_log_v2 (user_id, kind, source, target_id, occurred_at, payload_json)
      VALUES (?, 'attempt', 'kana', ?, ?, json_object('correct', NULL, 'evidence', json(?)))
    `);
    const addEvidence = (id: string, item: string, dim: "认读" | "听辨", ts: string, outcome: "pass" | "fail" = "pass") => {
      insertEvidence.run(user, id, ts, JSON.stringify({ user, item, dim, outcome, evidence: "strong", modality: "typed", ts }));
    };
    const earlier = "2026-09-01T01:00:00.000Z";
    for (const item of catalog.knowledgePoints) {
      if (item.type !== "kana" || !/^[ぁ-ゖ]$/u.test(item.form)) continue;
      for (const dim of ["认读", "听辨"] as const) {
        if (item.id === "k.あ" && dim === "听辨") continue;
        addEvidence(`${item.id}-${dim}`, item.id, dim, earlier);
      }
    }
    database.prepare("UPDATE learning_sessions SET cursor = step_count WHERE id = ?").run(daily.id);
    const almostReady = learner.view(user, 5).progress;
    assert.equal(almostReady.recognitionVerified, almostReady.total);
    assert.equal(almostReady.listeningVerified, almostReady.total - 1);
    assert.throws(() => learner.start(user, 5, "exit"), /阶段测试/);
    addEvidence("k.あ-听辨", "k.あ", "听辨", earlier);
    addEvidence("missed-after-practice", "k.あ", "听辨", now.toISOString(), "fail");
    const before = learner.view(user, 5).progress;
    assert.ok(before.recognition < before.total);
    assert.ok(before.listening < before.total);
    assert.equal(before.recognitionVerified, before.total);
    assert.equal(before.listeningVerified, before.total);
    assert.equal(before.levelReady, true);

    const responseMs = 10_000;
    for (const numberCorrect of [17, 18]) {
      let state = learner.start(user, 5, "exit");
      assert.equal(state.lesson?.mode, "exit");
      const exitId = state.lesson.id;
      for (let index = 0; index < 20; index += 1) {
        const question = state.lesson?.question;
        assert.ok(question?.prompt);
        state = learner.answer(user, 5, question.id, index < numberCorrect ? question.prompt : "", responseMs).state;
      }
      assert.deepEqual(state.exitResult, { total: 20, correct: numberCorrect, averageMs: responseMs, passed: numberCorrect === 18 });
      assert.equal(state.progress.kanaGraduated, numberCorrect === 18);
      if (numberCorrect === 18) {
        assert.equal(state.due, 0);
        assert.equal(state.lesson, null);
        assert.equal(state.progress.nextDue, null);
      } else {
        assert.ok(state.due > 0);
      }
      const milestones = readLearnerEvents(database, user)
        .filter((event): event is LearnerMilestoneEvent => event.kind !== "attempt");
      assert.deepEqual(milestones.map(({ kind, targetId, occurredAt }) => [kind, targetId, occurredAt]),
        numberCorrect === 18 ? [["exit_passed", exitId, now.toISOString()]] : []);
      const attemptsInTest = readLearnerEvents(database, user)
        .filter((event) => event.kind === "attempt").filter(({ sessionId }) => sessionId === exitId);
      assert.equal(attemptsInTest.length, 20);
      assert.ok(attemptsInTest.every(({ questionKind }) => questionKind === "exit"));
    }
    const testAttempts = readLearnerEvents(database, user)
      .filter((event) => event.kind === "attempt").filter(({ correct }) => correct !== null);
    assert.equal(testAttempts.length, 40);
    assert.ok(testAttempts.every(({ responseMs: recorded, strength }) => recorded === responseMs && strength === null));
    assert.equal(learner.view(user, 5).progress.exitPassed, true);
  } finally {
    database.close();
  }
});

test("历史出口测试按已保存的通过结果显示", (context) => {
  const database = openDatabaseWithStudyBridge(":memory:");
  context.after(() => database.close());
  const now = new Date("2026-12-01T01:00:00Z");
  const learner = new LearningCycle(database, loadContent(), () => now);
  database.prepare(`
    INSERT INTO learning_sessions (id, user_id, day, mode, steps_json, cursor, step_count, exit_passed)
    VALUES ('old-exit', 'old-learner', '2026-12-01', 'exit', '[]', 20, 20, 0)
  `).run();
  const insert = database.prepare(`
    INSERT INTO learning_answers (user_id, session_id, question_id, feedback_json, response_ms)
    VALUES ('old-learner', 'old-exit', ?, ?, 4000)
  `);
  for (let index = 0; index < 20; index += 1) {
    insert.run(`question-${index}`, JSON.stringify({ correct: index < 18 }));
  }
  catchUpLearnerEvents(database);
  const state = learner.view("old-learner", 5);
  assert.deepEqual(state.exitResult, { total: 20, correct: 18, averageMs: 4_000, passed: false });
  assert.equal(state.progress.exitPassed, false);
});

test("出口解锁、成绩和通过结果以本人对应场次的事件为准", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  const now = new Date("2026-12-01T01:00:00Z");
  const occurredAt = now.toISOString();
  const learner = new LearningCycle(database, loadContent(), () => now);
  database.exec(`
    INSERT INTO learning_sessions (id, user_id, day, mode, steps_json, cursor, step_count, exit_passed)
    VALUES ('current-exit', 'learner', '2026-12-01', 'exit', '[]', 20, 20, 0),
           ('flag-only', 'other', '2026-12-01', 'exit', '[]', 20, 20, 1);
    INSERT INTO learning_answers (user_id, session_id, question_id, feedback_json, response_ms)
    VALUES ('learner', 'current-exit', 'legacy-answer', '{"correct":false}', 1);
  `);
  appendLearnerMilestone(database, { userId: "learner", kind: "exit_passed", targetId: "current-exit", occurredAt });
  appendLearnerMilestone(database, { userId: "event-only", kind: "exit_passed", targetId: "missing-exit", occurredAt });
  for (const [index, userId, sessionId, questionKind, correct, responseMs] of [
    [0, "learner", "current-exit", "exit", true, 3000],
    [1, "learner", "current-exit", "exit", false, 4000],
    [2, "learner", "current-exit", "read", true, 100],
    [3, "learner", "previous-exit", "exit", true, 100],
    [4, "other", "current-exit", "exit", true, 100],
  ] as const) {
    appendLearnerAttempt(database, {
      userId, source: "kana", attemptId: `event-${index}`, occurredAt, correct, responseMs,
      kana: { sessionId, questionKind },
    });
  }

  assert.deepEqual(learner.view("learner", 5).exitResult, { total: 2, correct: 1, averageMs: 3500, passed: true });
  assert.equal(learner.hasPassedExit("event-only"), true);
  assert.equal(learner.view("event-only", 5).progress.exitPassed, true);
  assert.doesNotThrow(() => learner.start("event-only", 5, "exit"));
  assert.equal(learner.hasPassedExit("other"), false);
  assert.deepEqual(learner.view("other", 5).exitResult, { total: 0, correct: 0, averageMs: 0, passed: false });
});
