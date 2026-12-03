import { readFile } from "node:fs/promises";
import type { DatabaseSync } from "node:sqlite";
import { matchesFixedRecording, readFixedListeningPilot, readMountedFixedListening, type FixedListeningContent } from "../content/fixed-listening.ts";
import { classroomListening, listeningPreparationQuestions } from "../content/fixed-listening-preparation.ts";
import { loadContent, type ContentCatalog } from "../content/load.ts";
import { contentAudioFile } from "../content/n5-mounted-content.ts";
import { resolveContentScope, studyContentForScope } from "../content/release-scope.ts";
import type { FixedListeningPreparation, FixedListeningTranscript, FixedListeningView } from "../domain/fixed-listening.ts";
import { getDatabase } from "./database.ts";
import { katakanaEligible as hasCompletedCoreStarter } from "./katakana-content.ts";
import { appendRegularLearnerEvent, readLearnerEvents } from "./learner-events.ts";

export function configuredFixedListening(env: Record<string, string | undefined> = process.env) {
  return env.CURVE_REGULAR_MATERIAL === "1" && resolveContentScope(env.CURVE_CONTENT_SCOPE) === "trial";
}

function recordingVersion({ review }: FixedListeningContent) {
  return review.textVersion + "-" + review.audioSha256;
}

function playbackKey(materialId: string, version: string) {
  return materialId + ":" + version;
}

export class FixedListening {
  readonly #db: DatabaseSync;
  readonly #catalog: ContentCatalog;
  readonly #materials: readonly FixedListeningContent[];
  readonly #clock: () => Date;
  readonly #availablePrerequisites: ReadonlyMap<string, string>;
  readonly #contentDirectory: string | undefined;
  readonly #preparation = new Map<string, { card: FixedListeningPreparation; answerIndex: number }>();

  constructor(database: DatabaseSync, catalog: ContentCatalog,
    materials: readonly FixedListeningContent[] = readFixedListeningPilot(), clock = () => new Date(),
    contentDirectory = process.env.CURVE_N5_CONTENT_DIR) {
    this.#db = database;
    this.#catalog = catalog;
    this.#materials = materials;
    this.#clock = clock;
    this.#contentDirectory = contentDirectory;
    this.#availablePrerequisites = new Map(catalog.knowledgePoints.filter(({ levels }) => levels.includes("N5"))
      .map(({ id, type }) => [id, type]));
    const classroom = materials.find(({ id, pendingMappings, exercises }) =>
      id === classroomListening && !pendingMappings.length && exercises?.length);
    if (!classroom) return;
    for (const [id, { prompt, options, answerIndex }] of Object.entries(listeningPreparationQuestions)) {
      if (!classroom.prerequisites.some(({ itemId }) => itemId === id)) continue;
      const item = catalog.knowledgePoints.find((point) => point.id === id);
      if (item?.type !== "word") continue;
      const explanation = catalog.explanations.find(({ id: key }) => key === item.explanation_id);
      if (!explanation) continue;
      const { form, reading, sense } = item;
      this.#preparation.set(id, { card: { id, form, reading, meaning: sense, usage: explanation.body, prompt, options }, answerIndex });
    }
  }

  #available(user: string) {
    const cutoff = this.#clock().getTime();
    const events = readLearnerEvents(this.#db, user).filter(({ occurredAt }) => !occurredAt || Date.parse(occurredAt) <= cutoff);
    const completed = new Set(events.filter((event) => event.kind === "starter_completed").map(({ targetId }) => targetId));
    const eligible = hasCompletedCoreStarter(this.#catalog, completed) && events.some((event) =>
      event.kind === "exit_passed" && event.script === "hiragana");
    const played = new Map<string, string>();
    if (!eligible) return { eligible, materials: [], played, learned: new Set<string>() };

    const learned = new Set(this.#catalog.starterLessons.filter(({ id }) => completed.has(id)).flatMap(({ targets }) => targets));
    for (const event of events) {
      if (event.kind === "reading_introduced") learned.add(event.itemId);
      if (event.kind === "attempt" && event.evidence && "outcome" in event.evidence &&
          event.evidence.user === user && event.evidence.evidence === "strong" && event.evidence.outcome === "pass") {
        learned.add(event.evidence.item);
      }
      if (event.kind === "fixed_listening_played" && event.occurredAt) {
        played.set(playbackKey(event.materialId, event.recordingVersion), event.occurredAt);
      }
    }
    const materials = this.#materials.filter(({ prerequisites, pendingMappings }) => !pendingMappings.length &&
      prerequisites.every(({ itemId, type }) => this.#availablePrerequisites.get(itemId) === type && learned.has(itemId)));
    return { eligible, materials, played, learned };
  }

  view(user: string): FixedListeningView {
    const { eligible, materials, played, learned } = this.#available(user);
    const preparation = eligible ? [...this.#preparation.values()].map(({ card }) => card)
      .filter(({ id }) => !learned.has(id)) : [];
    return { eligible, materials: materials.map((material) => {
      const { id, title } = material;
      const version = recordingVersion(material);
      const audio = "/api/regular-listening/audio/" + id + "/" + version;
      return { id, title, version, audio, playedAt: played.get(playbackKey(id, version)) ?? null,
        ...(material.exercises?.length ? { hasExercises: true as const } : {}) };
    }), ...(preparation.length ? { preparation } : {}) };
  }

  prepare(user: string, itemId: string, optionIndex: number): { correct: boolean; state: FixedListeningView } | null {
    const question = this.#preparation.get(itemId);
    if (!question || !Number.isInteger(optionIndex) || question.card.options[optionIndex] === undefined) return null;
    const { eligible, learned } = this.#available(user);
    if (!eligible) return null;
    const correct = question.answerIndex === optionIndex;
    if (!learned.has(itemId)) {
      const outcome = { userId: user, materialId: classroomListening, occurredAt: this.#clock().toISOString() };
      const targetId = `fixed-listening-preparation:${itemId}`;
      this.#db.exec("SAVEPOINT record_listening_preparation");
      try {
        appendRegularLearnerEvent(this.#db, {
          ...outcome, kind: "reading_answered", targetId: `${targetId}:${optionIndex}`,
          questionIndex: Object.keys(listeningPreparationQuestions).indexOf(itemId), optionId: String(optionIndex), correct,
        });
        if (correct) appendRegularLearnerEvent(this.#db, { ...outcome, kind: "reading_introduced", targetId, itemId });
        this.#db.exec("RELEASE record_listening_preparation");
      } catch (error) {
        this.#db.exec("ROLLBACK TO record_listening_preparation; RELEASE record_listening_preparation");
        throw error;
      }
    }
    return { correct, state: this.view(user) };
  }

  reveal(user: string, materialId: string, version: string): FixedListeningTranscript | null {
    const { materials, played } = this.#available(user);
    const material = materials.find((entry) => entry.id === materialId && recordingVersion(entry) === version);
    if (!material || !played.has(playbackKey(materialId, version))) return null;
    const { text, reading, zh, exercises } = material;
    return { text, reading, zh, ...(exercises ? { exercises } : {}) };
  }

  async audio(user: string, materialId: string, version: string, beforeRead?: (asset: string) => void): Promise<Uint8Array<ArrayBuffer> | null> {
    const material = this.#available(user).materials.find((entry) => entry.id === materialId && recordingVersion(entry) === version);
    if (!material) return null;
    try {
      const path = contentAudioFile(material.audio, this.#contentDirectory);
      if (!path) return null;
      beforeRead?.(material.audio);
      const bytes = new Uint8Array(await readFile(path));
      return matchesFixedRecording(bytes, material) ? bytes : null;
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") return null;
      throw error;
    }
  }

  record(user: string, materialId: string, version: string) {
    const material = this.#available(user).materials.find((entry) => entry.id === materialId && recordingVersion(entry) === version);
    if (!material) return false;
    appendRegularLearnerEvent(this.#db, { userId: user, materialId, targetId: playbackKey(materialId, version),
      kind: "fixed_listening_played", recordingVersion: version, occurredAt: this.#clock().toISOString() });
    return true;
  }
}

let fixedListening: FixedListening | undefined;

export function getFixedListening() {
  if (!configuredFixedListening()) return null;
  if (fixedListening) return fixedListening;
  const directory = process.env.CURVE_N5_CONTENT_DIR;
  const content = directory ? readMountedFixedListening(directory) : readFixedListeningPilot();
  return fixedListening = new FixedListening(getDatabase(), studyContentForScope(loadContent(), "trial"), content);
}
