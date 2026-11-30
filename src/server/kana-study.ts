import { DefaultScheduler, Rating } from "ts-fsrs";
import { toHiragana } from "wanakana";
import { MASTERY_DIMENSIONS_BY_TYPE, type KnowledgePoint } from "../domain/content.ts";
import type { LearnerEvent } from "../domain/learner.ts";
import { transliterateJapaneseInput } from "../web/japanese-input.ts";

const dimensions = MASTERY_DIMENSIONS_BY_TYPE.kana;
const retention = 0.9;
const scheduler = await DefaultScheduler({
  version: "FSRS-7",
  desiredRetention: retention,
  enableShortTerm: true,
  learningSteps: ["1m", "10m"],
  relearningSteps: ["10m"],
  allowModelOverride: false,
  enableFuzz: false,
});

export type KanaItem = Extract<KnowledgePoint, { type: "kana" }>;
export type KanaDimension = (typeof dimensions)[number];
export type KanaMastery = {
  user: string;
  item: string;
  dim: KanaDimension;
  due: string;
  stability: number;
  difficulty: number;
  retrievability: number;
  lastOutcome: "pass" | "fail" | "hint";
  hasPassed: boolean;
};

export type KanaPlanStep =
  | { kind: "learn"; item: string }
  | { kind: "review"; item: string; dim: KanaDimension }
  | { kind: "practice"; item: string; dim: KanaDimension };

export type KanaDailyPlan = { date: string; estimatedSeconds: number; steps: KanaPlanStep[] };

type ReplayedCard = {
  item: string;
  dim: KanaDimension;
  card: ReturnType<typeof scheduler.newCard>;
  reviewedAt: Date;
  lastOutcome: KanaMastery["lastOutcome"];
  hasPassed: boolean;
};

export function replayKanaEvents(events: readonly LearnerEvent[], user: string, now: Date): KanaMastery[] {
  const cards = new Map<string, ReplayedCard>();
  const orderedEvents = events.toSorted((a, b) => Date.parse(a.ts) - Date.parse(b.ts));

  for (const event of orderedEvents) {
    if (event.user !== user || !("outcome" in event) || event.evidence !== "strong" || !event.item.startsWith("k.")) {
      continue;
    }

    const dim = dimensions.find((value) => value === event.dim);
    const reviewedAt = new Date(event.ts);
    if (!dim || reviewedAt > now) continue;

    const key = `${event.item}:${dim}`;
    const previous = cards.get(key);
    const grade = event.outcome === "pass" ? Rating.Good : Rating.Again;
    const { card } = scheduler.review({
      card: previous?.card ?? scheduler.newCard({ cardId: key, now: reviewedAt }),
      grade,
      now: reviewedAt,
    });
    cards.set(key, {
      item: event.item,
      dim,
      card,
      reviewedAt,
      lastOutcome: event.outcome,
      hasPassed: event.outcome === "pass" || Boolean(previous?.hasPassed),
    });
  }

  return [...cards.entries()].toSorted(([a], [b]) => a.localeCompare(b, "ja")).map(([, state]) => ({
    user,
    item: state.item,
    dim: state.dim,
    due: state.card.dueAt.toISOString(),
    stability: state.card.stability,
    difficulty: state.card.difficulty,
    retrievability: scheduler.model.forgettingCurve(state.card, scheduler.chrono.difference(state.reviewedAt, now)),
    lastOutcome: state.lastOutcome,
    hasPassed: state.hasPassed,
  }));
}

export function isKanaMastered(card: KanaMastery | undefined): boolean {
  return card?.lastOutcome === "pass" && card.retrievability >= retention;
}

const answerSeconds = 15;
const introductionSeconds = 20;
const newKanaSeconds = introductionSeconds + dimensions.length * answerSeconds;

function isVoiced(form: string): boolean {
  return /[\u3099\u309a]/u.test(form.normalize("NFD"));
}

export function planKanaDay({ date, now, budgetMinutes, kana, mastery }: {
  date: string;
  now: Date;
  budgetMinutes: number;
  kana: readonly KanaItem[];
  mastery: readonly KanaMastery[];
}): KanaDailyPlan {
  const budgetSeconds = Number.isFinite(budgetMinutes) ? Math.max(0, Math.floor(budgetMinutes * 60)) : 0;
  const hiragana = kana.filter(({ form }) => /^[ぁ-ゖ]$/u.test(form));
  const cards = new Map(mastery.map((card) => [`${card.item}:${card.dim}`, card]));
  const started = new Set(mastery.map(({ item }) => item));
  const at = now.getTime();
  const due = hiragana.flatMap(({ id }) => {
    if (!started.has(id)) return [];
    return dimensions.flatMap((dim) => {
      const card = cards.get(`${id}:${dim}`);
      const dueAt = card ? Date.parse(card.due) : Number.MIN_SAFE_INTEGER;
      return dueAt <= at ? [{ item: id, dim, dueAt, strength: card?.lastOutcome === "pass" ? card.retrievability : 0 }] : [];
    });
  });

  const steps: KanaPlanStep[] = due.toSorted((a, b) => a.strength - b.strength || a.dueAt - b.dueAt)
    .slice(0, Math.floor(budgetSeconds / answerSeconds))
    .map(({ item, dim }) => ({ kind: "review", item, dim }));
  let estimatedSeconds = steps.length * answerSeconds;

  const finishedClearKana = hiragana.every(({ id, form }) => isVoiced(form)
    || dimensions.every((dim) => cards.get(`${id}:${dim}`)?.hasPassed));
  for (const item of hiragana) {
    if (estimatedSeconds + newKanaSeconds > budgetSeconds) break;
    if (started.has(item.id) || (isVoiced(item.form) && !finishedClearKana)) continue;
    if (!item.relations.prereq.every((id) => dimensions.every((dim) => isKanaMastered(cards.get(`${id}:${dim}`))))) continue;

    steps.push({ kind: "learn", item: item.id });
    for (const dim of dimensions) steps.push({ kind: "practice", item: item.id, dim });
    estimatedSeconds += newKanaSeconds;
  }

  return { date, estimatedSeconds, steps };
}

const exactRomaji: ReadonlyMap<string, string> = new Map([["wo", "を"], ["di", "ぢ"], ["du", "づ"]]);
const homophones: Readonly<Record<string, string>> = { を: "お", ぢ: "じ", づ: "ず" };

export function gradeKanaAnswer(expectedKana: string, raw: string, allowHomophones = true): boolean {
  const folded = raw.normalize("NFKC").trim().toLowerCase();
  const actual = toHiragana(exactRomaji.get(folded) ?? transliterateJapaneseInput(folded), { passRomaji: true });
  if (!/^[ぁ-ゖー]+$/u.test(actual)) return false;

  const expected = toHiragana(expectedKana.normalize("NFKC"), { passRomaji: true });
  if (!allowHomophones) return actual === expected;
  const phonetic = (value: string) => value.replace(/[をぢづ]/gu, (kana) => homophones[kana]);
  return phonetic(actual) === phonetic(expected);
}
