import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import r1 from "../content-archive/n3/manifest-r1.json" with { type: "json" };
import r2 from "../content-archive/n3/manifest-r2.json" with { type: "json" };
import { loadContent } from "../src/content/load.ts";
import type { FormalStudyQuestion } from "../src/domain/formal-study.ts";
import { openDatabase } from "../src/server/database.ts";
import { buildFormalStudyProgress } from "../src/server/formal-study-progress.ts";
import { FormalStudySchedule } from "../src/server/formal-study-schedule.ts";
import { exportLearnerEvents } from "../src/server/learner-event-export.ts";
import { appendStudyAttempt, readLearnerEvents, readLearnerEvidence } from "../src/server/learner-events.ts";
import { N5StudyService } from "../src/server/n5-study.ts";

const user = "learner";
const now = new Date("2026-12-05T05:00:00Z");
const period = { item: "w.n3.c18796bfd9", id: "n3-c18796bfd9-01" };
const eventually = { item: "w.n3.eb2bf568d9", id: "n3-eb2bf568d9-01" };

function answer(database: DatabaseSync, target: typeof period, version: string, options: {
  source?: "n3-study" | "n4-study"; questionId?: string; attemptId?: string; context?: string;
} = {}) {
  const source = options.source ?? "n3-study";
  return appendStudyAttempt(database, source, {
    userId: user, day: "2026-12-05", sessionId: "fixture", attemptId: options.attemptId ?? target.id,
    contentVersion: version, questionId: options.questionId, reviewDue: false, submission: { kind: "choice", value: "一段时间" },
    evidence: { user, ts: now.toISOString(), item: target.item, dim: "知义", outcome: "pass", evidence: "strong", modality: "typed",
      context: options.context ?? `${source}:${target.id}` },
  });
}

function currentQuestion(target: typeof period): FormalStudyQuestion {
  return { id: target.id, item: target.item, cardId: target.id, level: "N3", contentVersion: r2.version, kind: "choice",
    dimension: "知义", prompt: "きかん是什么意思？", accepted: ["一段时间"], feedback: "期间", answerMode: "exact", estimatedSeconds: 20 };
}

test("仅排除确切 N3 r1 直译题的掌握证据，复习、进度与原始日志各自保留正确口径", () => {
  const temp = mkdtempSync(join(tmpdir(), "curve-n3-r1-evidence-"));
  const file = join(temp, "learners.sqlite");
  try {
    {
      using database = openDatabase(file);
      answer(database, period, r1.version);
      answer(database, eventually, r1.version);
      answer(database, { item: "new-version", id: period.id }, r2.version, { attemptId: "new-version", questionId: period.id });
      answer(database, { item: "other-source", id: period.id }, r1.version, { source: "n4-study", questionId: period.id });
      const schedule = new FormalStudySchedule(database, () => [period, eventually].map((target) => ({
        question: currentQuestion(target), introduced: true,
      })));
      assert.deepEqual(schedule.takeReview(user, now).map(({ item }) => item), [period.item]);
      const events = readLearnerEvents(database, user);
      assert.equal(events.length, 4);
      assert.deepEqual(buildFormalStudyProgress(events, user, now), {
        dimensions: [{ dimension: "知义", assessed: 3, mastered: 3 }],
      });
      assert.deepEqual(readLearnerEvidence(database, user).flatMap((evidence) => "item" in evidence ? [evidence.item] : []),
        [eventually.item, "new-version", "other-source"]);
    }
    const archived = [...exportLearnerEvents(file)].map((line) => JSON.parse(line));
    assert.equal(archived.length, 5);
    assert.equal(archived[1].contentVersion, r1.version);
    assert.equal(archived[1].submission?.value, "一段时间");
    assert.equal(archived[1].evidence?.evidence, "strong");
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("N5 预先重放掌握状态时也忽略带显式题号的旧 N3 直译证据", () => {
  using database = openDatabase(":memory:");
  answer(database, period, r1.version, { questionId: period.id, context: "旧课回退后写入" });
  const course = new N5StudyService(database, loadContent(), { resources: [], units: [{
    id: period.item, title: "期間", type: "word", explanation: "一段时间", examples: [], prerequisites: [],
    questions: [{ kind: "choice", dimension: "知义", prompt: "きかん是什么意思？", answerMode: "exact",
      accepted: ["一段时间"], options: ["一段时间", "别的时间"] }],
  }] }, { eligible: () => true, clock: () => now });
  assert.equal(course.view(user).progress?.mastered, 0);
  assert.equal(course.start(user).session?.step.kind, "learn");
});
