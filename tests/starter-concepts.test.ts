import assert from "node:assert/strict";
import { test } from "node:test";
import { loadContent } from "../src/content/load.ts";
import type { MasteryDimension } from "../src/domain/content.ts";
import { openDatabase } from "../src/server/database.ts";
import { appendLearnerAttempt, readLearnerEvidence } from "../src/server/learner-events.ts";
import { readTodayLearningActivity } from "../src/server/learning-activity.ts";
import { StarterConceptError, StarterConcepts } from "../src/server/starter-concepts.ts";
import { StarterStudy } from "../src/server/starter-study.ts";

const user = "concept-learner";
const time = new Date("2026-12-01T01:20:00Z");
const catalog = loadContent();
const particle = "c.助詞の読み";
const pointing = "c.こそあど";

function exposeDialogue(database: ReturnType<typeof openDatabase>) {
  const study = new StarterStudy(database, catalog, () => time);
  const lesson = study.act(user, true, { action: "start" }).lesson!;
  study.act(user, true, { action: "advance", lessonId: lesson.id, version: lesson.version });
}

function evidence(database: ReturnType<typeof openDatabase>, attemptId: string, item: string,
  dim: MasteryDimension, outcome: "pass" | "fail", strength: "strong" | "weak" = "strong") {
  appendLearnerAttempt(database, { userId: user, source: "starter", attemptId, occurredAt: time.toISOString(),
    responseMs: null, correct: outcome === "pass", evidence: {
      user, item, dim, outcome, evidence: strength, modality: "typed", ts: time.toISOString(),
    } });
}

test("打开对话后才展示首见概念，理解题由服务端判分，读完后仍能查阅", (t) => {
  const database = openDatabase(":memory:");
  t.after(() => database.close());
  const service = new StarterConcepts(database, catalog, () => time);
  const study = new StarterStudy(database, catalog, () => time);
  const lesson = study.act(user, true, { action: "start" }).lesson!;
  assert.deepEqual(service.view(user), { concepts: [] });
  assert.throws(() => service.act(user, { id: particle, action: "complete" }), StarterConceptError);

  const lessonRead = study.act(user, true, { action: "advance", lessonId: lesson.id, version: lesson.version }).lesson?.step;
  assert.ok(lessonRead?.kind === "read");
  const card = service.view(user).concepts[0];
  const check = catalog.starterConcepts.find(({ concept }) => concept.id === particle)!.checks[0];
  assert.equal(card.id, particle);
  assert.equal(card.state, "unread");
  assert.equal(card.suggested, "learn");
  assert.ok(card.examples.length > 0);
  assert.deepEqual(card.examples.map(({ audio }) => audio), lessonRead.dialogue.map(({ audio }) => audio));
  assert.deepEqual(Object.keys(card.check!).sort(), ["id", "options", "prompt"]);
  assert.throws(() => service.act("another-user", { id: particle, action: "complete" }), StarterConceptError);
  assert.throws(() => service.act(user, { id: particle, action: "complete" }), StarterConceptError);
  assert.throws(() => service.act(user, { id: particle, action: "answer", checkId: check.id, option: 20 }), StarterConceptError);
  const answer = { id: particle, action: "answer", checkId: check.id, option: check.answer } as const;
  assert.equal(service.act(user, { ...answer, option: (check.answer + 1) % check.options.length }).correct, false);
  const result = service.act(user, answer);
  assert.equal(result.correct, true);
  assert.equal(result.state.concepts[0].state, "read");
  assert.equal(result.state.concepts[0].check, null);
  assert.deepEqual(new StarterConcepts(database, catalog, () => time).act(user, answer), result);
  assert.throws(() => service.act(user, { ...answer, option: (check.answer + 1) % check.options.length }), StarterConceptError);
  assert.equal(readLearnerEvidence(database, user).filter((event) => "kind" in event && event.kind === "concept_read").length, 1);
  assert.equal(readTodayLearningActivity(database, user, time).answers, 0);
});

test("门槛按不同知识点的强证据计算，已经读完的概念在遗忘后仍可回看", (t) => {
  const database = openDatabase(":memory:");
  t.after(() => database.close());
  const service = new StarterConcepts(database, catalog, () => time);
  exposeDialogue(database);
  evidence(database, "kore-first", "w.これ.1", "读音", "pass");
  evidence(database, "kore-second", "w.これ.1", "产出", "pass");
  evidence(database, "sore-weak", "w.それ.1", "读音", "pass", "weak");
  assert.ok(!service.view(user).concepts.some(({ id }) => id === pointing));
  evidence(database, "sore-strong", "w.それ.1", "读音", "pass");
  const card = service.view(user).concepts.find(({ id }) => id === pointing);
  assert.equal(card?.suggested, "learn");
  const check = catalog.starterConcepts.find(({ concept }) => concept.id === pointing)!.checks[0];
  service.act(user, { id: pointing, action: "answer", checkId: check.id, option: check.answer });
  evidence(database, "sore-fail", "w.それ.1", "读音", "fail");
  evidence(database, "kore-fail", "w.これ.1", "读音", "fail");
  evidence(database, "sore-weak-fail", "w.それ.1", "读音", "fail", "weak");
  assert.equal(service.view(user).concepts.find(({ id }) => id === pointing)?.state, "read");
  assert.equal(service.view(user).concepts.find(({ id }) => id === pointing)?.suggested, null);
  evidence(database, "sore-again", "w.それ.1", "听辨", "fail");
  assert.equal(service.view(user).concepts.find(({ id }) => id === pointing)?.suggested, "revisit");
  const result = service.act(user, { id: pointing, action: "revisit" });
  assert.equal(result.state.concepts.find(({ id }) => id === pointing)?.suggested, null);
  service.act(user, { id: pointing, action: "revisit" });
  assert.equal(readLearnerEvidence(database, user).filter((event) => "kind" in event && event.kind === "concept_reshown").length, 1);
});

test("两道理解题逐题保存，趣味概念读完即可留档", (t) => {
  const database = openDatabase(":memory:");
  t.after(() => database.close());
  const original = catalog.starterConcepts[0];
  const initial = original.checks[0];
  const second = { ...initial, id: initial.id + ".second" };
  const triviaId = "c.test.trivia";
  const fixtures = { ...catalog, starterConcepts: [
    { ...original, concept: { ...original.concept, check: [initial.id, second.id] }, checks: [initial, second] },
    { ...original, concept: { ...original.concept, id: triviaId, kind: "trivia" as const, check: [] }, checks: [] },
  ] };
  exposeDialogue(database);
  const service = new StarterConcepts(database, fixtures, () => time);
  assert.throws(() => service.act(user, { id: particle, action: "answer", checkId: second.id, option: second.answer }), StarterConceptError);
  service.act(user, { id: particle, action: "answer", checkId: initial.id, option: initial.answer });
  const resumed = new StarterConcepts(database, fixtures, () => time);
  assert.equal(resumed.view(user).concepts[0].check?.id, second.id);
  assert.equal(resumed.view(user).concepts[0].state, "unread");
  assert.equal(resumed.act(user, { id: particle, action: "answer", checkId: second.id, option: second.answer }).state.concepts[0].state, "read");
  assert.equal(resumed.act(user, { id: triviaId, action: "complete" }).state.concepts.find(({ id }) => id === triviaId)?.state, "read");
});
