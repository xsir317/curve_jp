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

export function peakReviewLoad(runs: readonly DailyLoad[][], lastDay: number, windowDays = 30) {
  let mean = 0;
  let p95 = 0;
  for (let end = Math.min(windowDays, lastDay); end <= lastDay; end++) {
    const window = summarizeReviewLoad(runs, Math.max(1, end - windowDays + 1), end);
    mean = Math.max(mean, window.mean);
    p95 = Math.max(p95, window.p95!);
  }
  return { mean, p95 };
}

type TimeTier = { newPerDay: number; meanMinutes: number; p95Minutes: number };
const p95BudgetFactor = 1.1;

export function recommendNewPerDay(tiers: readonly TimeTier[], budget: number) {
  return tiers.filter(({ meanMinutes, p95Minutes }) => meanMinutes <= budget && p95Minutes <= budget * p95BudgetFactor)
    .reduce<number | null>((best, { newPerDay }) => Math.max(best ?? 0, newPerDay), null);
}

function positiveInteger(value: string) {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 1) throw new Error(`需要正整数，收到 ${value}`);
  return number;
}

function runScenario(words: number, newPerDay: number, days: number, runCount: number, errorRate: number,
  newSeconds: number, reviewSeconds: number) {
  const lastNewDay = Math.ceil(words / newPerDay);
  const checkpoints = [...new Set([30, 100, 200, lastNewDay, days])]
    .filter((day) => day <= days).sort((a, b) => a - b);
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
  const peak = peakReviewLoad(runs, Math.min(lastNewDay, days));
  return {
    newPerDay, errorRate, lastNewDay,
    observedErrorRate: reviewCount ? errorCount / reviewCount : null,
    meanTotalReviews: reviewCount / runCount,
    peakReviews: peak,
    meanMinutes: (newPerDay * newSeconds + peak.mean * reviewSeconds) / 60,
    p95Minutes: (newPerDay * newSeconds + peak.p95 * reviewSeconds) / 60,
    windows: checkpoints.map((lastDay) => {
      const firstDay = Math.max(1, lastDay - 29);
      return { firstDay, lastDay, ...summarizeReviewLoad(runs, firstDay, lastDay) };
    }),
  };
}

if (import.meta.main) {
  const { values } = parseArgs({ options: {
    words: { type: "string", default: "2500" },
    "new-per-day": { type: "string" },
    days: { type: "string" },
    runs: { type: "string", default: "32" },
    "new-seconds": { type: "string", default: "30" },
    "review-seconds": { type: "string", default: "20" },
  } });
  const words = positiveInteger(values.words);
  const rates = values["new-per-day"] ? [positiveInteger(values["new-per-day"])] : [4, 6, 8, 10, 12];
  const days = values.days ? positiveInteger(values.days) : Math.max(300, Math.ceil(words / Math.min(...rates)) + 50);
  const runCount = positiveInteger(values.runs);
  const newSeconds = positiveInteger(values["new-seconds"]);
  const reviewSeconds = positiveInteger(values["review-seconds"]);
  const errorRates = [0.05, 0.10, 0.13];
  const scenarios = rates.flatMap((rate) => errorRates.map((errorRate) =>
    runScenario(words, rate, days, runCount, errorRate, newSeconds, reviewSeconds)));
  const recommendations = [10, 15, 20, 25, 30, 40, 45, 60].map((budgetMinutes) => ({
    budgetMinutes,
    byErrorRate: errorRates.map((errorRate) => ({ errorRate,
      newPerDay: recommendNewPerDay(scenarios.filter((scenario) => scenario.errorRate === errorRate), budgetMinutes),
    })),
  }));
  console.log(JSON.stringify({
    words, days, runCount, newSeconds, reviewSeconds, p95BudgetFactor, scenarios, recommendations,
    coversFullIntroduction: scenarios.every(({ lastNewDay }) => days >= lastNewDay),
  }, null, 2));
}
