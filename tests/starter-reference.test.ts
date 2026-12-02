import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkContentReferences, loadContent } from "../src/content/load.ts";
import { studyContentForScope } from "../src/content/release-scope.ts";
import { StarterTextReadingSchema } from "../src/domain/content.ts";
import { openDatabase } from "../src/server/database.ts";
import { exportLearnerEvents } from "../src/server/learner-event-export.ts";
import { appendLearnerMilestone, readLearnerEvents } from "../src/server/learner-events.ts";
import { readTodayLearningActivity } from "../src/server/learning-activity.ts";
import { StarterConcepts } from "../src/server/starter-concepts.ts";
import { StarterReplay, StarterReplayError } from "../src/server/starter-replay.ts";
import { StarterStudy } from "../src/server/starter-study.ts";
import { readReviewDecisions } from "../tools/build-n5-content-review.mjs";

const stamp = new Date("2026-12-02T08:00:00Z");
const clock = () => stamp;
const user = "reference-user";
const catalog = loadContent();

test("手册沿用实际开放的起步课词义和句型，只显示已经呈现的课", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  const starter = new StarterStudy(database, catalog, clock);
  const concepts = new StarterConcepts(database, catalog, clock);
  const lesson = starter.act(user, true, { action: "start" }).lesson!;
  assert.equal(concepts.view(user).explanations, undefined);
  starter.act(user, true, { action: "advance", lessonId: lesson.id, version: lesson.version });

  const state = concepts.view(user);
  assert.ok(state.concepts.some(({ id }) => id === "c.助詞の読み"));
  assert.ok(state.explanations?.some(({ kind, label, meaning }) => kind === "word" && label === "みず" && meaning === "水"));
  assert.ok(state.explanations?.some(({ id, kind }) => id === "g.は.主題" && kind === "grammar"));
  assert.ok(state.explanations?.every(({ id, label }) => id !== "w.朝.1" && label !== "水"));
  assert.equal(concepts.view("another-learner").explanations, undefined);
});

test("起步手册的补充阅读与通过复核的原始对话逐句一致", () => {
  const [reading] = catalog.starterTextReadings;
  assert.equal(reading.id, "starter.04");
  assert.equal(reading.afterLesson, "starter.03");
  const draft = JSON.parse(readFileSync("docs/content-staging/n5/full/curriculum.json", "utf8")) as {
    id: string; title: string; dialogue: unknown[];
  }[];
  const source = draft.find(({ id }) => id === reading.id);
  assert.ok(source);
  assert.equal(reading.title, source.title);
  assert.deepEqual(reading.lines, source.dialogue);
  const decision = readReviewDecisions(readFileSync(reading.review.source, "utf8")).get(reading.id);
  assert.equal(decision?.status, "通过");
  assert.equal(decision?.version, reading.review.version);
  assert.equal(StarterTextReadingSchema.safeParse({
    ...reading, review: { ...reading.review, status: "draft" },
  }).success, false);
  assert.throws(() => checkContentReferences({ ...catalog, starterTextReadings: [reading, reading] }), /重复的补充阅读/);
  assert.throws(() => checkContentReferences({ ...catalog, starterTextReadings: [{ ...reading, afterLesson: "starter.missing" }] }),
    /找不到起步课 starter\.missing/);
});

test("前三节完成后只在本人试用手册开放文字对话，保留正式起步课进度", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  const trial = studyContentForScope(catalog, "trial");
  const starter = new StarterStudy(database, trial, clock);
  const concepts = new StarterConcepts(database, trial, clock);
  for (const lessonId of ["starter.01", "starter.02"]) {
    appendLearnerMilestone(database, { userId: user, kind: "starter_completed", targetId: lessonId, occurredAt: stamp.toISOString() });
  }
  assert.equal(concepts.view(user).readings, undefined);

  appendLearnerMilestone(database, { userId: user, kind: "starter_completed", targetId: "starter.03", occurredAt: stamp.toISOString() });
  const before = starter.view(user, true);
  const events = readLearnerEvents(database, user);
  const [reading] = concepts.view(user).readings ?? [];
  assert.ok(reading);
  assert.deepEqual(Object.keys(reading), ["id", "title", "lines"]);
  assert.ok(reading.lines.every((line) => !("audio" in line)));
  assert.equal(concepts.view("another-learner").readings, undefined);
  assert.equal(new StarterConcepts(database, studyContentForScope(catalog, "published"), clock).view(user).readings, undefined);
  assert.equal(before.total, 3);
  assert.equal(before.completed, 3);
  assert.equal(before.nextLesson, null);
  assert.throws(() => concepts.act(user, { id: reading.id, action: "complete" }), /概念尚未开放/);
  assert.deepEqual(starter.view(user, true), before);
  assert.deepEqual(readLearnerEvents(database, user), events);
});

test("回放只采用当前学员实际完成播放的同版本对话，并保留首次时间", (context) => {
  const dir = mkdtempSync(join(tmpdir(), "curve-replay-"));
  const path = join(dir, "replay.sqlite");
  const database = openDatabase(path);
  context.after(() => {
    database.close();
    rmSync(dir, { recursive: true, force: true });
  });
  let now = stamp;
  const starter = new StarterStudy(database, catalog, clock);
  const replay = new StarterReplay(database, catalog, () => now);
  const lesson = starter.act(user, true, { action: "start" }).lesson!;
  assert.equal(lesson.step.kind, "listen");
  if (lesson.step.kind !== "listen") return;
  const { audio } = lesson.step;
  appendLearnerMilestone(database, { userId: user, kind: "starter_completed", targetId: "starter.02", occurredAt: stamp.toISOString() });
  assert.deepEqual(replay.view(user), { replays: [] });
  assert.throws(() => replay.record(user, lesson.id, ["different-recording"]), StarterReplayError);
  assert.throws(() => replay.record("another-learner", lesson.id, audio), StarterReplayError);

  replay.record(user, lesson.id, audio);
  now = new Date(stamp.getTime() + 1000);
  replay.record(user, lesson.id, audio);
  assert.deepEqual(replay.view(user), {
    replays: [{ lessonId: lesson.id, title: lesson.title, audio, playedAt: stamp.toISOString() }],
  });
  assert.deepEqual(replay.view("another-learner"), { replays: [] });
  assert.equal(readTodayLearningActivity(database, user, now).answers, 0);
  const events = [...exportLearnerEvents(path)].map((row) => JSON.parse(row));
  assert.ok(events.some(({ kind, lessonId }) => kind === "starter_dialogue_played" && lessonId === lesson.id));

  const modified = structuredClone(catalog);
  const material = modified.materials.find(({ id }) => id === modified.starterLessons[0].dialogue[0])!;
  material.audio = modified.materials.find(({ audio: replacement }) => replacement && replacement !== material.audio)!.audio;
  assert.deepEqual(new StarterReplay(database, modified, clock).view(user), { replays: [] });
});
