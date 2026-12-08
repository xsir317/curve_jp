import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadContent } from "./src/content/load.ts";
import { getDatabase } from "./src/server/database.ts";
import { CourseStudyService } from "./src/server/formal-lesson-study.ts";
import { FormalStudySchedule } from "./src/server/formal-study-schedule.ts";
import { recordFormalStudyEncounter } from "./src/server/formal-study-store.ts";
import { appendLearnerAttempt, appendLearnerMilestone, appendN5StudyAttempt, readLearnerEvents } from "./src/server/learner-events.ts";
import { LearningCycle } from "./src/server/learning.ts";
import { N4StudyService } from "./src/server/n4-study.ts";
import { N5StudyService } from "./src/server/n5-study.ts";
import { StarterReview } from "./src/server/starter-review.ts";
import { StarterStudy } from "./src/server/starter-study.ts";

// Run from the application root via stdin in a container with an isolated scratch mount.
assert.equal(process.env.CURVE_DB_PATH, "/scratch/grouped-study-rehearsal.sqlite");
const mode = process.env.CHECK_MODE;
assert.ok(["seed-old", "seed-new", "resume-bridge", "reopen-candidate"].includes(mode));
const database = getDatabase();
const catalog = loadContent();
const now = new Date("2026-12-08T05:00:00.000Z");
const prior = "2026-11-03T03:00:00.000Z";
const clock = () => now;
const users = { kana: "fixture-kana", n5: "fixture-n5", formal: "fixture-formal", starter: "fixture-starter", reveal: "fixture-reveal", old: "fixture-old" };
const words = ["甲", "乙", "丙"];
const units = words.map((title, index) => ({
  id: "fixture.n5." + index, type: "word", title, explanation: title, examples: [], prerequisites: [],
  questions: [{ kind: "input", dimension: "读音", prompt: title, answerMode: "kana", accepted: ["あたたかい"] }],
}));
const cards = words.map((title, index) => ({
  id: "fixture.card." + index, kind: "vocabulary", title, explanation: title, audio: "n4.fixture-" + index, examples: [],
}));
const questions = cards.map(({ id: cardId }, index) => ({
  id: "fixture.question." + index, cardId, kind: "reading", item: "fixture.n4." + index,
  dimension: "读音", prompt: cardId, accepted: ["あす"], feedback: "あす",
}));
const n4Course = { version: "grouped-rollback-fixture", modules: [{ id: "module", title: "课程",
  lessons: [{ id: "lesson", title: "第一课", cards, questions }] }] };
const n4 = new N4StudyService(database, n4Course, { clock });
const formal = new CourseStudyService(database, "review", undefined, { clock });
formal.useSchedule(new FormalStudySchedule(database, (user) => n4.reviewCandidates(user), () => "fixture-audio-version"));
const n5 = new N5StudyService(database, catalog, { units, resources: [] }, { clock, eligible: () => true });
const kana = new LearningCycle(database, catalog, clock, "published");
const starter = new StarterReview(database, catalog, clock);
const revealed = new StarterStudy(database, catalog, clock);
const checkIntegrity = () => {
  assert.equal(database.prepare("PRAGMA user_version").get().user_version, 19);
  assert.equal(database.prepare("PRAGMA quick_check").get().quick_check, "ok");
  assert.deepEqual(database.prepare("PRAGMA foreign_key_check").all(), []);
};

function enroll(user) {
  database.prepare(`INSERT INTO account_users (id, username, username_key, password_salt, password_hash)
    VALUES (?, ?, ?, 'isolated-fixture', 'isolated-fixture')`).run(user, user, user);
}

function currentAttempts(user) {
  return readLearnerEvents(database, user).filter((event) => event.kind === "attempt" && event.occurredAt === now.toISOString());
}

function assertWeakAttempts() {
  for (const [user, count] of [[users.kana, 1], [users.n5, 3], [users.formal, 3], [users.starter, 1]]) {
    const attempts = currentAttempts(user);
    assert.equal(attempts.length, count, user);
    assert.ok(attempts.every((entry) => entry.correct && entry.strength === "weak"
      && entry.evidence?.context === "grouped-review"), user);
  }
}

if (mode === "seed-old") {
  for (const user of Object.values(users)) enroll(user);
  const opened = n4.start(users.old, "lesson").session;
  const legacy = n4.next(users.old, { sessionId: opened.id, stepId: opened.step.id }).session;
  assert.equal(legacy.step.kind, "question");
  assert.equal(legacy.step.question.id, questions[0].id);
  console.log("Current image saved the original per-card N4 plan.");
} else if (mode === "seed-new") {
  const legacy = n4.start(users.old, "lesson").session;
  assert.equal(legacy.step.question.id, questions[0].id);
  const input = { sessionId: legacy.id, stepId: legacy.step.id, attemptId: randomUUID(), elapsedMs: 150, answer: "あす" };
  n4.answer(users.old, input);
  assert.equal(currentAttempts(users.old).at(-1)?.strength, "strong");
  assert.equal(n4.next(users.old, input).session.step.card.id, cards[1].id);

  for (const item of catalog.knowledgePoints.filter(({ type, form }) => type === "kana" && /^[あいうえ]$/u.test(form))) {
    appendLearnerAttempt(database, { userId: users.kana, source: "kana", attemptId: "fixture-" + item.id,
      occurredAt: prior, correct: false, responseMs: 100,
      evidence: { user: users.kana, item: item.id, dim: "听辨", ts: prior, outcome: "fail", evidence: "strong", modality: "typed" } });
  }
  assert.equal(kana.start(users.kana, 2).lesson.question.reviewPreview, true);

  for (const { id } of units) {
    appendN5StudyAttempt(database, { userId: users.n5, attemptId: id, sessionId: "fixture-prior", day: prior.slice(0, 10),
      reviewDue: true, evidence: { user: users.n5, ts: prior, item: id, dim: "读音", outcome: "fail", evidence: "strong", modality: "typed" },
      submission: { kind: "typed", value: "fixture" } });
  }
  assert.equal(n5.start(users.n5).session.step.reviewPreview, true);

  for (const { id } of cards) {
    recordFormalStudyEncounter(database, { userId: users.formal, level: "N4", lessonId: "lesson", targetId: id,
      occurredAt: prior, contentVersion: n4Course.version });
  }
  assert.equal(formal.review(users.formal).session.step.reviewPreview, true);

  appendLearnerMilestone(database, { userId: users.starter, kind: "starter_completed", targetId: "starter.01", occurredAt: prior });
  assert.ok(starter.start(users.starter, 3, undefined, true).session?.preview);

  database.prepare(`INSERT INTO starter_study_progress (user_id, lesson_id, stage, version)
    VALUES (?, 'starter.01', 'substitution', 0)`).run(users.reveal);
  const result = revealed.act(users.reveal, true, { action: "reveal", lessonId: "starter.01", version: 0 }).lesson;
  assert.equal(result?.step.revealed, true);
  console.log("Candidate resumed the old plan and froze new preview and revealed-answer snapshots.");
} else if (mode === "resume-bridge") {
  let state = kana.view(users.kana, 2);
  assert.equal(state.newItems, 0);
  assert.equal(state.lesson.question.reviewPreview, true);
  while (state.lesson.question.kind === "learn") state = kana.answer(users.kana, 2, state.lesson.question.id, "", 100).state;
  const rawKana = database.prepare("SELECT steps_json, cursor FROM learning_sessions WHERE id = ?").get(state.lesson.id);
  const targetKana = JSON.parse(rawKana.steps_json)[rawKana.cursor].kana;
  assert.equal(kana.answer(users.kana, 2, state.lesson.question.id, targetKana, 100).feedback?.correct, true);

  let n5State = n5.start(users.n5).session;
  assert.equal(n5State.step.reviewPreview, true);
  while (n5State.step.kind === "learn") n5State = n5.next(users.n5, { sessionId: n5State.id, stepId: n5State.step.id }).session;
  for (let index = 0; index < 3; index++) {
    assert.equal(n5State.step.kind, "review");
    n5.answer(users.n5, { sessionId: n5State.id, questionId: n5State.step.question.id, attemptId: randomUUID(), elapsedMs: 150, answer: "あたたかい" });
    n5State = n5.next(users.n5, { sessionId: n5State.id, stepId: n5State.step.id }).session;
  }

  let formalState = formal.review(users.formal).session;
  assert.equal(formalState.step.reviewPreview, true);
  while (formalState?.step.kind === "card") {
    const stepId = formalState.step.id;
    const key = stepId + "-card";
    const card = formalState.step.card;
    assert.deepEqual(formal.audioReference(users.formal, key),
      { reference: "n4.fixture-" + cards.findIndex(({ id }) => id === card.id), revision: "fixture-audio-version", level: "N4" });
    assert.equal(formal.audioReference(users.old, key), null);
    assert.equal(formal.currentReportTarget(users.formal, { sessionId: formalState.id, stepId })?.contentVersion, n4Course.version);
    formalState = formal.next(users.formal, { sessionId: formalState.id, stepId }).session;
  }
  while (formalState) {
    const input = { sessionId: formalState.id, stepId: formalState.step.id, attemptId: randomUUID(), elapsedMs: 150, answer: "あす" };
    formal.answer(users.formal, input);
    formalState = formal.next(users.formal, input).session;
  }

  const pending = starter.view(users.starter, 3).session;
  assert.ok(pending?.preview);
  const audio = pending.preview.cards.find((card) => card.audio)?.audio;
  assert.ok(audio && starter.audioFile(users.starter, audio.split("/").at(-1)));
  assert.equal(starter.audioFile(users.old, audio.split("/").at(-1)), null);
  assert.equal(starter.continuePreview(users.starter, pending.preview.id).session?.preview, undefined);
  const question = pending.question;
  const current = JSON.parse(database.prepare("SELECT questions_json FROM starter_review_sessions WHERE user_id = ?")
    .get(users.starter).questions_json)[pending.position - 1];
  const raw = question.kind === "listen" ? current.correctOption : current.reading;
  assert.equal(starter.answer(users.starter, 3, question.id, raw, 150).feedback?.correct, true);

  const result = revealed.view(users.reveal, true).lesson;
  assert.equal(result.step.revealed, true);
  assert.equal(revealed.currentReportTarget(users.reveal, result.id, result.version)?.context.correct, undefined);
  assert.equal(revealed.act(users.reveal, true, { action: "advance", lessonId: result.id, version: result.version }).lesson.step.kind, "complete");
  assertWeakAttempts();
  console.log("Rollback bridge resumed every frozen state, retained audio permissions, and wrote only weak guided attempts.");
} else {
  assertWeakAttempts();
  assert.equal(revealed.view(users.reveal, true).completed, 1);
  assert.equal(currentAttempts(users.reveal)[0].correct, null);
  assert.equal(n4.view(users.old).session.step.card.id, cards[1].id);
  console.log("Candidate re-opened the bridge writes with evidence, original lesson progress, and completion intact.");
}
checkIntegrity();
