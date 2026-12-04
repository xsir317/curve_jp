import assert from "node:assert/strict";
import { test } from "node:test";
import { toRomaji } from "wanakana";
import { loadContent } from "../src/content/load.ts";
import type { KnowledgePoint } from "../src/domain/content.ts";
import type { Question } from "../src/domain/study.ts";
import { openDatabase } from "../src/server/database.ts";
import { katakanaPracticeWords } from "../src/server/katakana-content.ts";
import { LearningCycle } from "../src/server/learning.ts";
import { appendLearnerAttempt, appendLearnerMilestone, readLearnerEvents } from "../src/server/learner-events.ts";

const now = new Date("2026-12-02T01:00:00Z");
const clock = () => now;
const user = "katakana-learner";

function finishedSyllabus(database: ReturnType<typeof openDatabase>) {
  const catalog = loadContent();
  const template = catalog.knowledgePoints.find((item): item is Extract<KnowledgePoint, { type: "word" }> => item.type === "word")!;
  const words = Array.from({ length: 150 }, (_, index) => ({ ...template, id: `test.word.${index}`, form: `word${index}` }));
  catalog.knowledgePoints.push(...words);
  const templateLesson = catalog.starterLessons[0];
  for (let number = 4; number <= 25; number++) {
    catalog.starterLessons.push({ ...templateLesson, id: `starter.${String(number).padStart(2, "0")}`,
      targets: words.slice((number - 4) * 7, (number - 3) * 7).map(({ id }) => id) });
  }
  for (const { id } of catalog.starterLessons) {
    appendLearnerMilestone(database, { userId: user, kind: "starter_completed", targetId: id, occurredAt: now.toISOString() });
  }
  return catalog;
}

function passHiragana(database: ReturnType<typeof openDatabase>) {
  appendLearnerMilestone(database, { userId: user, kind: "exit_passed", targetId: "hiragana-exit", occurredAt: now.toISOString() });
}

test("片假名在完整起步课程毕业后才开放，发布范围及其他用户保持锁定", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  const catalog = finishedSyllabus(database);
  const unit = new LearningCycle(database, catalog, clock, "trial", "katakana");
  assert.equal(unit.view(user, 5).eligible, false);
  assert.equal(unit.start(user, 5).lesson, null);
  passHiragana(database);
  assert.equal(unit.view(user, 5).eligible, true);
  assert.equal(unit.view("another-user", 5).eligible, false);
  assert.equal(new LearningCycle(database, catalog, clock, "published", "katakana").view(user, 5).enabled, false);
  assert.equal(new LearningCycle(database, loadContent(), clock, "trial", "katakana").view(user, 5).eligible, false);
  assert.equal(new LearningCycle(database, catalog, clock, "trial").view(user, 5).katakanaEligible, true);
});

test("片假名单独续学，学卡对照平假名并共用录音，片假名作答写入自己的知识点", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  const catalog = finishedSyllabus(database);
  passHiragana(database);
  const unit = new LearningCycle(database, catalog, clock, "trial", "katakana");
  const learn = unit.start(user, 1).lesson?.question;
  assert.equal(learn?.kind, "learn");
  assert.equal(learn.prompt, "ア");
  assert.equal(learn.pairedKana, "あ");
  const hiragana = catalog.knowledgePoints.filter((item) => item.type === "kana").find(({ id }) => id === "k.あ");
  assert.equal(unit.audioFile(user, learn.id), hiragana?.audio);
  assert.equal(new LearningCycle(database, catalog, clock, "trial", "katakana").view(user, 1).lesson?.question?.id, learn.id);
  assert.equal(new LearningCycle(database, catalog, clock, "trial").audioFile(user, learn.id), null);
  const read = unit.answer(user, 1, learn.id, "", 500).state.lesson?.question;
  assert.equal(read?.kind, "read");
  const result = unit.answer(user, 1, read.id, "a", 500);
  assert.equal(result.feedback?.correct, true);
  assert.equal(result.state.progress.recognitionVerified, 1);
  assert.equal(readLearnerEvents(database, user).some((event) => event.kind === "attempt" && event.evidence && "item" in event.evidence && event.evidence.item === "k.ア"), true);
  const group = new LearningCycle(database, catalog, clock, "trial").learningOverview(user).n5.groups.find(({ id }) => id === "katakana");
  assert.equal(group?.learning, 1);
});

test("片假名独立通过外来词验证，毕业后不再排自动单字复习并保留已验证进度", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  const catalog = finishedSyllabus(database);
  passHiragana(database);
  let time = now;
  const unit = new LearningCycle(database, catalog, () => time, "trial", "katakana");
  assert.equal(unit.view(user, 5).progress.kanaGraduated, false);
  assert.throws(() => unit.start(user, 5, "exit"), /片假名/);
  const katakana = catalog.knowledgePoints.filter((item) => item.type === "kana").filter(({ form }) => /^[ァ-ヶ]$/u.test(form));
  for (const { id } of katakana) {
    for (const dim of ["认读", "听辨"] as const) {
      appendLearnerAttempt(database, {
        userId: user, source: "kana", attemptId: `${id}:${dim}`, occurredAt: now.toISOString(),
        responseMs: 1, correct: true,
        evidence: { user, item: id, dim, outcome: "pass", ts: now.toISOString(), modality: "typed", evidence: "strong" },
      });
    }
  }
  for (const numberCorrect of [17, 18]) {
    let state = unit.start(user, 5, "exit");
    assert.equal(state.lesson?.total, 20);
    const words = new Set<string>();
    for (let index = 0; index < 20; index++) {
      const question = state.lesson?.question;
      assert.ok(question?.prompt);
      assert.match(question.prompt, /^[ァ-ヶー]+$/u);
      words.add(question.prompt);
      state = unit.answer(user, 5, question.id, index < numberCorrect ? question.prompt : "", 500).state;
    }
    assert.equal(words.size, 20);
    assert.equal(state.exitResult?.correct, numberCorrect);
    assert.equal(state.exitResult?.passed, numberCorrect === 18);
    assert.equal(state.progress.kanaGraduated, numberCorrect === 18);
    assert.equal(state.progress.recognitionVerified, 71);
    assert.equal(state.progress.listeningVerified, 71);
    if (numberCorrect === 18) {
      assert.equal(state.due, 0);
      assert.equal(state.lesson, null);
      assert.equal(state.progress.nextDue, null);
    }
  }
  time = new Date("2027-01-02T01:00:00Z");
  assert.equal(unit.view(user, 5).due, 0);
  assert.equal(unit.view(user, 5).newItems, 0);
  assert.equal(unit.start(user, 5).lesson, null);
  assert.equal(unit.view(user, 5).progress.nextDue, null);
  assert.equal(new LearningCycle(database, catalog, () => time, "trial").view(user, 5).exitResult, null);
  assert.equal(new LearningCycle(database, catalog, () => time, "trial").learningOverview(user).n5.nextDue, null);
});

test("片假名日课只在学习者已验证所需字符后安排外来词拼读", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  const catalog = finishedSyllabus(database);
  passHiragana(database);
  let time = now;
  const unit = new LearningCycle(database, catalog, () => time, "trial", "katakana");
  let state = unit.start(user, 30);
  const verified = new Map<string, Set<string>>();
  let loanwords = 0;
  while (state.lesson?.question) {
    const { id, kind, prompt }: Question = state.lesson.question;
    const audio = unit.audioFile(user, id);
    const listened = catalog.knowledgePoints.filter((item) => item.type === "kana")
      .find(({ form, audio: itemAudio }) => /^[ァ-ヶ]$/u.test(form) && itemAudio === audio)?.form;
    const answer = kind === "listen" ? listened! : prompt ?? "";
    if (kind === "read" || kind === "listen") {
      const dimensions = verified.get(answer) ?? new Set();
      dimensions.add(kind);
      verified.set(answer, dimensions);
    }
    if (kind === "word") {
      for (const kana of prompt!) assert.equal(verified.get(kana)?.size, 2, `${kana} in ${prompt}`);
      loanwords++;
    }
    state = unit.answer(user, 30, id, kind === "read" ? toRomaji(answer) : answer, 500).state;
  }
  assert.equal(loanwords, 0, "未验证的单字不能靠同一课次的计划提前解锁外来词");

  for (const item of ["k.パ", "k.ン"]) {
    for (const dim of ["认读", "听辨"] as const) {
      appendLearnerAttempt(database, {
        userId: user, source: "kana", attemptId: `${item}:${dim}`, occurredAt: now.toISOString(),
        responseMs: 1, correct: true,
        evidence: { user, item, dim, outcome: "pass", ts: now.toISOString(), modality: "typed", evidence: "strong" },
      });
      const dimensions = verified.get(item.slice(2)) ?? new Set();
      dimensions.add(dim === "认读" ? "read" : "listen");
      verified.set(item.slice(2), dimensions);
    }
  }
  time = new Date("2026-12-03T01:00:00Z");
  const lesson = unit.start(user, 30).lesson;
  const row = database.prepare("SELECT steps_json FROM learning_sessions WHERE id = ?").get(lesson?.id ?? "");
  assert.ok(row?.steps_json);
  const steps = JSON.parse(String(row.steps_json)) as { kind: string; kana: string; meaning?: string }[];
  const practice = steps.find(({ kind }) => kind === "word");
  assert.ok(practice?.meaning);
  assert.ok(katakanaPracticeWords.find(({ form }) => form === practice.kana)?.prerequisites.every((id) => verified.get(id.slice(2))?.size === 2));
});
