import type { DatabaseSync } from "node:sqlite";
import { loadContent, type ContentCatalog } from "../content/load.ts";
import { resolveContentScope, studyContentForScope } from "../content/release-scope.ts";
import type { StarterConceptLesson } from "../domain/content.ts";
import type {
  DialogueLine, StarterConceptAction, StarterConceptCard, StarterConceptResult, StarterConceptState, StarterReferenceItem,
} from "../domain/study.ts";
import { audioAssetId } from "./audio-asset.ts";
import { getDatabase } from "./database.ts";
import { appendStarterConceptEvent, readLearnerEvents, type LearnerAttemptEvent } from "./learner-events.ts";
import { isMastered, replayMastery } from "./mastery.ts";
import { createStarterAudioLookup } from "./starter-study.ts";

export class StarterConceptError extends Error {}

type Plan = StarterConceptLesson & { examples: DialogueLine[] };

function conceptKey(...parts: (string | number)[]) {
  return "concept:" + JSON.stringify(parts);
}

function revisitTrigger(attempts: LearnerAttemptEvent[], items: readonly string[], since: number) {
  const failures = new Map<string, { count: number; seq: number }>();
  for (const { seq, userId, evidence } of attempts) {
    if (seq <= since || !evidence || !("outcome" in evidence) || evidence.user !== userId ||
        evidence.evidence !== "strong" || !items.includes(evidence.item)) continue;
    const { item, outcome } = evidence;
    if (outcome === "pass") failures.delete(item);
    if (outcome === "fail") failures.set(item, { count: (failures.get(item)?.count ?? 0) + 1, seq });
  }
  return Math.max(0, ...[...failures.values()].filter(({ count }) => count >= 2).map(({ seq }) => seq));
}

export class StarterConcepts {
  readonly #database: DatabaseSync;
  readonly #plans: Plan[];
  readonly #lessonExplanations: Map<string, StarterReferenceItem[]>;
  readonly #readings: ContentCatalog["starterTextReadings"];
  readonly #clock: () => Date;

  constructor(database: DatabaseSync, catalog: ContentCatalog, clock: () => Date = () => new Date()) {
    this.#database = database;
    this.#clock = clock;
    this.#readings = catalog.starterTextReadings;
    const materials = new Map(catalog.materials.map((material) => [material.id, material]));
    const items = new Map(catalog.knowledgePoints.map((item) => [item.id, item]));
    this.#lessonExplanations = new Map(catalog.starterLessons.map(({ id, targets }) => [id, targets.flatMap((target): StarterReferenceItem[] => {
      const item = items.get(target);
      if (item?.type === "word") return [{ id: target, kind: "word", label: item.reading, meaning: item.sense }];
      if (item?.type === "grammar") return [{ id: target, kind: "grammar", label: item.pattern, meaning: item.meaning }];
      return [];
    })]));
    const audioUrl = createStarterAudioLookup();
    this.#plans = catalog.starterConcepts.map((plan) => ({
      ...plan,
      examples: plan.body.examples.map((id) => {
        const material = materials.get(id);
        if (!material?.audio) throw new Error(`起步概念缺少语音材料 ${id}`);
        return { reading: material.reading, zh: material.zh, audio: audioUrl(material.audio) };
      }),
    }));
  }

  #project(user: string, now: Date) {
    const events = readLearnerEvents(this.#database, user).filter(({ occurredAt }) => !occurredAt || Date.parse(occurredAt) <= now.getTime());
    const rows = this.#database.prepare(`
      SELECT lesson_id FROM starter_study_progress WHERE user_id = ? AND stage <> 'listen'
    `).all(user) as { lesson_id: string }[];
    const completed = new Set(events.flatMap((event) => event.kind === "starter_completed" ? [event.targetId] : []));
    const exposed = new Set([...completed, ...rows.map(({ lesson_id }) => lesson_id)]);
    const attempts = events.filter((event) => event.kind === "attempt");
    const records = new Set(events.flatMap((event) =>
      event.kind === "concept_read" || event.kind === "concept_checkpoint" ? [event.targetId] : []));
    const mastered = new Set(replayMastery(attempts.flatMap(({ evidence }) => evidence ? [evidence] : []), user, now)
      .filter(isMastered).map(({ item }) => item));

    const entries = this.#plans.flatMap(({ concept, body, checks, lessons, examples }) => {
      const { id, title, trigger, applies_to: items } = concept;
      if (!lessons.some((lesson) => exposed.has(lesson))) return [];
      const read = records.has(conceptKey(id, "read"));
      const answered = new Set(checks.filter(({ id: check }) => records.has(conceptKey(id, "check", check))).map(({ id }) => id));
      if (!read && !answered.size && trigger.mode === "after_examples" && items.filter((item) => mastered.has(item)).length < trigger.min_mastered) {
        return [];
      }
      const since = events.findLast((event) =>
        "evidence" in event && event.evidence && "concept" in event.evidence && event.evidence.concept === id)?.seq ?? 0;
      const repeat = read ? revisitTrigger(attempts, items, since) : 0;
      const next = !read ? checks.find(({ id }) => !answered.has(id)) : undefined;
      const card: StarterConceptCard = {
        id, title, body: body.text, examples, lessonIds: lessons, check: next ? { id: next.id, prompt: next.prompt, options: next.options } : null,
        state: read ? "read" : "unread", suggested: !read ? "learn" : repeat ? "revisit" : null,
      };
      return [{ card, checks, answered, next, repeat }];
    });
    const explanations = new Map<string, StarterReferenceItem>();
    for (const [lesson, items] of this.#lessonExplanations) {
      if (!exposed.has(lesson)) continue;
      for (const item of items) explanations.set(item.id, item);
    }
    return { entries, explanations: [...explanations.values()], completed };
  }

  #view(user: string, now: Date): StarterConceptState {
    const { entries, explanations, completed } = this.#project(user, now);
    const readings = this.#readings.filter(({ afterLesson }) => completed.has(afterLesson))
      .map(({ id, title, lines }) => ({ id, title, lines }));
    return {
      concepts: entries.map(({ card }) => card),
      ...(explanations.length ? { explanations } : {}),
      ...(readings.length ? { readings } : {}),
    };
  }

  view(user: string): StarterConceptState {
    return this.#view(user, this.#clock());
  }

  canPlayCourseAudio(user: string, asset: string): boolean {
    const matches = ({ audio }: DialogueLine) => audioAssetId(audio) === asset;
    if (!this.#plans.some(({ examples }) => examples.some(matches))) return false;
    return this.#project(user, this.#clock()).entries.some(({ card }) => card.examples.some(matches));
  }

  act(user: string, input: StarterConceptAction): StarterConceptResult {
    this.#database.exec("BEGIN IMMEDIATE");
    try {
      const now = this.#clock();
      const stamp = now.toISOString();
      const { id } = input;
      const entry = this.#project(user, now).entries.find(({ card }) => card.id === id);
      if (!entry) throw new StarterConceptError("这个概念尚未开放。");

      const complete = () => appendStarterConceptEvent(this.#database, user, conceptKey(id, "read"), stamp,
        { user, concept: id, kind: "concept_read", ts: stamp });
      let correct: boolean | undefined;
      if (input.action === "answer") {
        const check = entry.checks.find(({ id }) => id === input.checkId);
        const alreadyAnswered = entry.answered.has(input.checkId);
        if (!check || !Number.isInteger(input.option) || input.option < 0 || input.option >= check.options.length ||
            (alreadyAnswered ? input.option !== check.answer : entry.next?.id !== check.id)) {
          throw new StarterConceptError("理解题已更新，请重新打开概念。");
        }
        correct = input.option === check.answer;
        if (correct && !alreadyAnswered) {
          appendStarterConceptEvent(this.#database, user, conceptKey(id, "check", check.id), stamp);
          if (entry.answered.size + 1 === entry.checks.length) complete();
        }
      } else if (input.action === "complete") {
        if (entry.next) throw new StarterConceptError("请先完成理解题。");
        if (entry.card.state !== "read") complete();
      } else if (entry.repeat) {
        appendStarterConceptEvent(this.#database, user, conceptKey(id, "revisit", entry.repeat), stamp,
          { user, concept: id, kind: "concept_reshown", ts: stamp });
      }

      const state = this.#view(user, now);
      this.#database.exec("COMMIT");
      return correct === undefined ? { state } : { state, correct };
    } catch (error) {
      this.#database.exec("ROLLBACK");
      throw error;
    }
  }
}

let starterConcepts: StarterConcepts | undefined;

export function getStarterConcepts() {
  return starterConcepts ??= new StarterConcepts(getDatabase(), studyContentForScope(loadContent(), resolveContentScope()));
}
