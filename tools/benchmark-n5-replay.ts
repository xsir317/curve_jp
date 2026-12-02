import assert from "node:assert/strict";
import { mkdtempSync, rmSync, rmdirSync } from "node:fs";
import { arch, availableParallelism, cpus, platform, tmpdir, totalmem } from "node:os";
import { join } from "node:path";
import type { MasteryDimension } from "../src/domain/content.ts";
import { openDatabase } from "../src/server/database.ts";
import { appendLearnerAttempt, appendRegularLearnerEvent, readLearnerEvidence } from "../src/server/learner-events.ts";
import { replayMastery } from "../src/server/mastery.ts";

const user = "synthetic-n5";
const vocabularyCount = 686;
const grammarCount = 86;
const calendarDays = 90;
const warmupRuns = 8;
const measuredRuns = 41;
const dayMs = 24 * 60 * 60_000;
const start = Date.UTC(2026, 8, 1, 11);
const studyDays = Array.from({ length: calendarDays }, (_, day) => day).filter((day) => day % 7 !== 6);
const args = process.argv.slice(2);
assert.ok(args.length === 0 || (args.length === 1 && args[0] === "--stress"), "可选参数为 --stress。");
const scenario = args.length ? "stress" : "typical";

type PlannedAttempt = { item: string; dimension: MasteryDimension; review: boolean };
const days = studyDays.map(() => [] as PlannedAttempt[]);

function schedule(item: string, itemIndex: number, firstDay: number, dimensions: readonly MasteryDimension[]) {
  dimensions.forEach((dimension, phase) => {
    [0, 3, 12, 30, 55].forEach((interval, reviewIndex) => {
      if (interval > 0 && scenario === "typical" && (itemIndex * 13 + phase * 7 + reviewIndex * 11) % 100 >= 22) return;
      const day = days[firstDay + phase + interval];
      if (day) day.push({ item, dimension, review: interval > 0 });
    });
  });
}

for (let index = 0; index < vocabularyCount; index++) {
  const dimensions: readonly MasteryDimension[] = index % 6 === 0 ? ["产出", "听辨"] : ["产出", "读音", "听辨"];
  schedule(`w.synthetic.${index + 1}`, index, Math.floor(index * studyDays.length / vocabularyCount), dimensions);
}
for (let index = 0; index < grammarCount; index++) {
  schedule(`g.synthetic.${index + 1}`, vocabularyCount + index, Math.floor(index * studyDays.length / grammarCount),
    ["接续", "产出"]);
}

function summarize(samples: readonly number[]) {
  const sorted = samples.toSorted((a, b) => a - b);
  const percentile = (fraction: number) => sorted[Math.ceil(sorted.length * fraction) - 1];
  return { median: Number(percentile(0.5).toFixed(2)), p95: Number(percentile(0.95).toFixed(2)) };
}

const directory = mkdtempSync(join(tmpdir(), "curve-n5-replay-"));
const filename = join(directory, "events.sqlite");
try {
  const database = openDatabase(filename);
  try {
    database.exec("BEGIN IMMEDIATE");
    let attempt = 0;
    let readingEvents = 0;
    const dimensions: Partial<Record<MasteryDimension, number>> = {};
    for (const [day, activities] of days.entries()) {
      const first = start + studyDays[day] * dayMs;
      for (const [index, { item, dimension, review }] of activities.entries()) {
        const stamp = new Date(first + index * 15_000).toISOString();
        const responseMs = 2_000 + ((attempt * 439) % 9_000);
        const correct = (attempt * 53) % 100 < (review ? 88 : 72);
        attempt++;
        dimensions[dimension] = (dimensions[dimension] ?? 0) + 1;
        appendLearnerAttempt(database, {
          userId: user, source: "starter", attemptId: `synthetic-${attempt}`, occurredAt: stamp,
          responseMs, correct, reviewDue: review,
          evidence: { user, item, dim: dimension, outcome: correct ? "pass" : "fail", evidence: "strong",
            modality: "typed", response_ms: responseMs, ts: stamp },
        });
      }
      if (day % 2 === 0) {
        const materialId = `synthetic-reading-${day}`;
        const position = { userId: user, materialId, occurredAt: new Date(first + 2_000_000).toISOString() };
        appendRegularLearnerEvent(database, { ...position, kind: "reading_answered", targetId: `${materialId}:0`,
          questionIndex: 0, optionId: "chosen", correct: day % 4 === 0 });
        appendRegularLearnerEvent(database, { ...position, kind: "reading_completed", targetId: materialId });
        readingEvents += 2;
      }
    }
    database.exec("COMMIT; PRAGMA wal_checkpoint(TRUNCATE);");

    const observedAt = new Date(start + calendarDays * dayMs);
    const evidence = readLearnerEvidence(database, user);
    const cards = replayMastery(evidence, user, observedAt);
    assert.equal(evidence.length, attempt);
    assert.equal(new Set(cards.map(({ item }) => item)).size, vocabularyCount + grammarCount);

    const readReplay = () => replayMastery(readLearnerEvidence(database, user), user, observedAt);
    const cases = [
      { name: "read_and_validate_ms", run: () => readLearnerEvidence(database, user), samples: [] as number[] },
      { name: "replay_validated_ms", run: () => replayMastery(evidence, user, observedAt), samples: [] as number[] },
      { name: "read_and_replay_once_ms", run: readReplay, samples: [] as number[] },
      { name: "read_and_replay_three_times_ms", run: () => { readReplay(); readReplay(); readReplay(); }, samples: [] as number[] },
    ];
    for (let run = 0; run < warmupRuns + measuredRuns; run++) {
      // Rotate the order to distribute cache and garbage collection effects across workloads.
      for (let index = 0; index < cases.length; index++) {
        const workload = cases[(run + index) % cases.length];
        const before = performance.now();
        workload.run();
        if (run >= warmupRuns) workload.samples.push(performance.now() - before);
      }
    }
    console.log(JSON.stringify({
      fixture: { scenario, vocabularySenses: vocabularyCount, grammarUses: grammarCount, calendarDays,
        studyDays: studyDays.length, gradedAttempts: attempt, dimensions, extraReadingEvents: readingEvents, cards: cards.length,
        averageAttemptsPerStudyDay: Number((attempt / studyDays.length).toFixed(1)) },
      runtime: { platform: platform(), architecture: arch(), cpu: cpus()[0]?.model,
        parallelism: availableParallelism(), vmMemoryGiB: Number((totalmem() / 1024 ** 3).toFixed(1)),
        node: process.versions.node, sqlite: process.versions.sqlite },
      warmupRunsPerWorkload: warmupRuns, measuredRunsPerWorkload: measuredRuns,
      timings: Object.fromEntries(cases.map(({ name, samples }) => [name, summarize(samples)])),
    }, null, 2));
  } finally {
    database.close();
  }
} finally {
  for (const suffix of ["", "-shm", "-wal"]) rmSync(filename + suffix, { force: true });
  rmdirSync(directory);
}
