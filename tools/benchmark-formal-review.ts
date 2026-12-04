import assert from "node:assert/strict";
import { mkdtempSync, rmSync, rmdirSync } from "node:fs";
import { arch, cpus, platform, tmpdir } from "node:os";
import { join } from "node:path";
import { getN3FormalStudyCourse } from "../src/content/n3-course.ts";
import { openDatabase } from "../src/server/database.ts";
import { FormalStudySchedule } from "../src/server/formal-study-schedule.ts";
import { recordFormalStudyCompletion, recordFormalStudyEncounter } from "../src/server/formal-study-store.ts";
import { appendStudyAttempt, readLearnerEvidence } from "../src/server/learner-events.ts";
import { studyDay } from "../src/server/learning-activity.ts";
import { replayMastery } from "../src/server/mastery.ts";
import { CourseStudyService } from "../src/server/n4-study.ts";
import { N3StudyService } from "../src/server/n3-study.ts";

const [contentDirectory = ".local/n3-r1", rawAttempts = "10000"] = process.argv.slice(2);
const attemptCount = Number(rawAttempts);
assert.ok(Number.isSafeInteger(attemptCount) && attemptCount > 0, "作答数须为正整数。");
const course = getN3FormalStudyCourse({ CURVE_CONTENT_SCOPE: "trial", CURVE_N3_CONTENT_DIR: contentDirectory });
assert.ok(course, "需要已审核的 N3 内容包。");
const lessons = course.modules.flatMap(({ lessons }) => lessons);
const questions = lessons.flatMap((lesson) => lesson.questions);
const abilities = [...new Map(questions.map((question) => [JSON.stringify([question.item, question.dimension]), question])).values()];
const user = "synthetic-n3";
const end = Date.parse("2026-12-05T04:00:00Z");
const interval = 20 * 60_000;
const warmup = 5;
const samples = 21;

function summary(values: number[]) {
  const ordered = values.toSorted((a, b) => a - b);
  const percentile = (fraction: number) => Number(ordered[Math.ceil(ordered.length * fraction) - 1].toFixed(2));
  return { median: percentile(0.5), p95: percentile(0.95) };
}

const temporary = mkdtempSync(join(tmpdir(), "curve-formal-review-"));
const filename = join(temporary, "synthetic.sqlite");
try {
  using database = openDatabase(filename);
  database.exec("BEGIN IMMEDIATE");
  const firstSeen = new Date(end - (attemptCount + 1) * interval).toISOString();
  for (const lesson of lessons) {
    const milestone = { userId: user, level: "N3" as const, occurredAt: firstSeen, contentVersion: course.version, lessonId: lesson.id };
    for (const card of lesson.cards) recordFormalStudyEncounter(database, { ...milestone, targetId: card.id });
    recordFormalStudyCompletion(database, { ...milestone, targetId: lesson.id });
  }
  for (let index = 0; index < attemptCount; index++) {
    const question = abilities[index % abilities.length];
    const now = new Date(end - (attemptCount - index) * interval);
    const correct = (index * 31) % 100 < 82;
    appendStudyAttempt(database, "n3-study", {
      userId: user, attemptId: `synthetic-${index}`, sessionId: "synthetic-history", day: studyDay(now), contentVersion: course.version,
      questionId: question.id, reviewDue: index >= abilities.length,
      evidence: { user, item: question.item, dim: question.dimension, ts: now.toISOString(), outcome: correct ? "pass" : "fail",
        evidence: question.evidence ?? "strong", modality: "typed", context: `n3-study:${question.id}`, response_ms: 3800 },
      submission: { kind: question.kind === "choice" ? "choice" : "typed", value: correct ? question.accepted[0] : "synthetic-wrong-answer" },
    });
  }
  database.exec("COMMIT; PRAGMA wal_checkpoint(TRUNCATE);");

  const now = new Date(end);
  const n3 = new N3StudyService(database, course, { clock: () => now });
  const review = new CourseStudyService(database, "review", undefined, { clock: () => now });
  const schedule = new FormalStudySchedule(database, (id) => n3.reviewCandidates(id));
  n3.useSchedule(schedule);
  review.useSchedule(schedule);
  const evidence = readLearnerEvidence(database, user);
  assert.equal(evidence.length, attemptCount);
  const view = review.view(user);
  const workloads = {
    read_validate_ms: () => readLearnerEvidence(database, user),
    replay_validated_ms: () => replayMastery(evidence, user, now),
    n3_course_view_ms: () => n3.view(user),
    shared_review_view_ms: () => review.view(user),
  };
  const cases = Object.entries(workloads).map(([name, run]) => ({ name, run, results: [] as number[] }));
  for (let iteration = 0; iteration < warmup + samples; iteration++) {
    for (let index = 0; index < cases.length; index++) {
      const current = cases[(iteration + index) % cases.length];
      const start = performance.now();
      current.run();
      const elapsed = performance.now() - start;
      if (iteration >= warmup) current.results.push(elapsed);
    }
  }
  console.log(JSON.stringify({
    fixture: { version: course.version, modules: course.modules.length, lessons: lessons.length,
      cards: lessons.reduce((total, lesson) => total + lesson.cards.length, 0), questions: questions.length,
      abilities: abilities.length, attempts: attemptCount, due: view.outstandingDue, withinBudget: view.due },
    runtime: { platform: platform(), arch: arch(), cpu: cpus()[0]?.model, node: process.versions.node, sqlite: process.versions.sqlite },
    warmup, samples, timings: Object.fromEntries(cases.map(({ name, results }) => [name, summary(results)])),
  }, null, 2));
} finally {
  for (const suffix of ["", "-shm", "-wal"]) rmSync(filename + suffix, { force: true });
  rmdirSync(temporary);
}
