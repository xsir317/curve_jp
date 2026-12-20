import { randomInt } from "node:crypto";
import type { MasteryDimension } from "../domain/content.ts";

type WordStep = {
  cardId: string;
  seconds: number;
  question?: { item: string; dimension: MasteryDimension };
  canDelay?: boolean;
};

function sameWord(first: WordStep, second: WordStep) {
  return first.cardId === second.cardId || (first.question && first.question.item === second.question?.item);
}

// Only reorder an unstarted, already budgeted slice. A non-word step ends a run.
export function spaceWordPractice<T>(steps: T[], describe: (step: T) => WordStep | undefined,
  start = 0, end = steps.length) {
  const slots = steps.slice(start, end).map(describe);
  for (let first = 0; first < slots.length;) {
    if (!slots[first]) { first++; continue; }
    const cards = new Set<string>();
    const practice = new Map<string, { previous?: number; last: number }>();
    const elapsed = [0];
    let lastCard = first;
    let lastQuestion = first;
    let next = first;
    while (slots[next]) {
      const { cardId, question, seconds } = slots[next]!;
      if (!question) {
        lastCard = next;
        cards.add(cardId);
      } else if (cards.has(cardId)) {
        lastQuestion = next;
        practice.set(cardId, { previous: practice.get(cardId)?.last, last: next });
      }
      elapsed.push(elapsed.at(-1)! + seconds);
      next++;
    }
    // Keep the initial exercise and bring back at most one earlier word at group end.
    let best: { index: number; distance: number } | undefined;
    for (const { previous, last: index } of practice.values()) {
      if (previous === undefined || index >= lastCard || lastQuestion <= lastCard) continue;
      const slot = slots[index]!;
      if (!slot.canDelay || sameWord(slots[index - 1]!, slots[index + 1]!) || sameWord(slot, slots[lastQuestion]!)) continue;
      const gap = elapsed[lastQuestion - first + 1] - elapsed[previous - first + 1] - slot.seconds;
      const distance = Math.abs(gap - 600);
      if (distance <= 180 && (!best || distance < best.distance)) best = { index, distance };
    }
    if (best) {
      const [delayed] = steps.splice(start + best.index, 1);
      steps.splice(start + lastQuestion, 0, delayed);
    }
    first = next;
  }
}

export function splitStudyGroups<T>(items: readonly T[]): T[][] {
  if (!items.length) return [];
  const count = Math.max(1, Math.round(items.length / 5), Math.ceil(items.length / 6));
  const size = Math.floor(items.length / count);
  const remainder = items.length % count;
  let start = 0;
  return Array.from({ length: count }, (_, index) => {
    const end = start + size + (index < remainder ? 1 : 0);
    const group = items.slice(start, end);
    start = end;
    return group;
  });
}

export function mixStudyQuestions<T>(items: readonly T[], itemOf: (entry: T) => string,
  priority?: (entry: T) => number, previousItem?: string): T[] {
  const queues = Map.groupBy(items, itemOf);
  if (priority) for (const queue of queues.values()) queue.sort((a, b) => priority(a) - priority(b));
  const firstTaught = queues.size >= 3 ? queues.keys().next().value : undefined;
  const result: T[] = [];
  while (queues.size) {
    const eligible = [...queues].filter(([item]) => item !== previousItem && (result.length > 0 || item !== firstTaught));
    const candidates = eligible.length ? eligible : [...queues];
    // Favor the longest queues so that other targets remain available between repeated questions.
    const longest = Math.max(...candidates.map(([, queue]) => queue.length));
    const tied = candidates.filter(([, queue]) => queue.length === longest);
    const [item, queue] = tied[randomInt(tied.length)];
    result.push(queue.shift()!);
    if (!queue.length) queues.delete(item);
    previousItem = item;
  }
  return result;
}
