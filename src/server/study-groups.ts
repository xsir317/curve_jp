import { randomInt } from "node:crypto";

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
