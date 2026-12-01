import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadContent } from "../src/content/load.ts";
import { openDatabase } from "../src/server/database.ts";
import { exportLearnerEvents } from "../src/server/learner-event-export.ts";
import { appendLearnerMilestone } from "../src/server/learner-events.ts";
import { readTodayLearningActivity } from "../src/server/learning-activity.ts";
import { StarterConcepts } from "../src/server/starter-concepts.ts";
import { StarterReplay, StarterReplayError } from "../src/server/starter-replay.ts";
import { StarterStudy } from "../src/server/starter-study.ts";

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
