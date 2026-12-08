import { parseArgs } from "node:util";
import { Rating } from "ts-fsrs";
import { masteryScheduler } from "../src/server/mastery.ts";

type SimulationOptions = { words: number; newPerDay: number; days: number; errorRate: number; seed: number };
type DailyLoad = { introduced: number; reviews: number; errors: number };
type Scheduler = ReturnType<typeof masteryScheduler>;
type ScheduledWord = { card: ReturnType<Scheduler["newCard"]>; randomState: number };

const startMs = Date.UTC(2026, 0, 1, 12);
const dayMs = 86_400_000;

function randomReview(word: ScheduledWord) {
  // Each word keeps its own stream so the same attempt gets the same draw across scenarios.
  word.randomState = (word.randomState + 0x6D2B79F5) | 0;
  let value = word.randomState;
  value = Math.imul(value ^ (value >>> 15), value | 1);
  value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
  return ((value ^ (value >>> 14)) >>> 0) / 2 ** 32;
}

export function simulateReviewLoad({ words, newPerDay, days, errorRate, seed }: SimulationOptions): DailyLoad[] {
  const scheduler = masteryScheduler();
  const queue = Array.from({ length: days }, () => [] as ScheduledWord[]);
  const results: DailyLoad[] = [];
  let learned = 0;

  function schedule(word: ScheduledWord, grade: typeof Rating.Good | typeof Rating.Again, day: number, now: Date) {
    word.card = scheduler.review({ card: word.card, grade, now }).card;
    // One daily session. Short steps wait for the next session, even if already due today.
    const nextDay = Math.max(day + 1, Math.ceil((word.card.dueAt.getTime() - startMs) / dayMs));
    queue[nextDay]?.push(word);
  }

  for (const [day, due] of queue.entries()) {
    const now = new Date(startMs + day * dayMs);
    let errors = 0;
    for (const word of due) {
      const failed = randomReview(word) < errorRate;
      errors += Number(failed);
      schedule(word, failed ? Rating.Again : Rating.Good, day, now);
    }
    const introduced = Math.min(newPerDay, words - learned);
    for (let index = 0; index < introduced; index++) {
      learned++;
      const card = scheduler.newCard({ cardId: `synthetic-n2:${learned}`, now });
      const randomState = seed ^ Math.imul(learned, 0x9E3779B1);
      schedule({ card, randomState }, Rating.Good, day, now);
    }
    results.push({ introduced, reviews: due.length, errors });
  }
  return results;
}

export function summarizeReviewLoad(runs: readonly DailyLoad[][], firstDay: number, lastDay: number) {
  const counts = runs.flatMap((run) => run.slice(firstDay - 1, lastDay).map(({ reviews }) => reviews))
    .sort((a, b) => a - b);
  return {
    mean: counts.reduce((total, count) => total + count, 0) / counts.length,
    p95: counts[Math.ceil(counts.length * 0.95) - 1],
    max: counts.at(-1),
  };
}

function positiveInteger(value: string) {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 1) throw new Error(`需要正整数，收到 ${value}`);
  return number;
}

if (import.meta.main) {
  const { values } = parseArgs({ options: {
    words: { type: "string", default: "2500" },
    "new-per-day": { type: "string", default: "10" },
    days: { type: "string", default: "300" },
    runs: { type: "string", default: "32" },
  } });
  const words = positiveInteger(values.words);
  const newPerDay = positiveInteger(values["new-per-day"]);
  const days = positiveInteger(values.days);
  const runCount = positiveInteger(values.runs);
  const checkpoints = [...new Set([30, 100, 200, Math.ceil(words / newPerDay), days])]
    .filter((day) => day <= days).sort((a, b) => a - b);
  const scenarios = [0.10, 0.13].map((errorRate) => {
    const runs = Array.from({ length: runCount }, (_, index) => simulateReviewLoad({
      words, newPerDay, days, errorRate, seed: Math.imul(index + 1, 0x85EBCA6B),
    }));
    let reviewCount = 0;
    let errorCount = 0;
    for (const run of runs) {
      for (const { reviews, errors } of run) {
        reviewCount += reviews;
        errorCount += errors;
      }
    }
    return {
      errorRate,
      observedErrorRate: reviewCount ? errorCount / reviewCount : null,
      meanTotalReviews: reviewCount / runCount,
      windows: checkpoints.map((lastDay) => {
        const firstDay = Math.max(1, lastDay - 29);
        return { firstDay, lastDay, ...summarizeReviewLoad(runs, firstDay, lastDay) };
      }),
    };
  });
  console.log(JSON.stringify({ words, newPerDay, days, runCount, scenarios }, null, 2));
}
