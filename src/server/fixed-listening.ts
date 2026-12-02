import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { matchesFixedRecording, readFixedListeningPilot, type FixedListeningContent } from "../content/fixed-listening.ts";
import { loadContent, type ContentCatalog } from "../content/load.ts";
import { resolveContentScope, studyContentForScope } from "../content/release-scope.ts";
import type { FixedListeningTranscript, FixedListeningView } from "../domain/fixed-listening.ts";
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

  constructor(database: DatabaseSync, catalog: ContentCatalog,
    materials: readonly FixedListeningContent[] = readFixedListeningPilot(), clock = () => new Date()) {
    this.#db = database;
    this.#catalog = catalog;
    this.#materials = materials;
    this.#clock = clock;
    this.#availablePrerequisites = new Map(catalog.knowledgePoints.filter(({ levels }) => levels.includes("N5"))
      .map(({ id, type }) => [id, type]));
  }

  #available(user: string) {
    const cutoff = this.#clock().getTime();
    const events = readLearnerEvents(this.#db, user).filter(({ occurredAt }) => !occurredAt || Date.parse(occurredAt) <= cutoff);
    const completed = new Set(events.filter((event) => event.kind === "starter_completed").map(({ targetId }) => targetId));
    const eligible = hasCompletedCoreStarter(this.#catalog, completed) && events.some((event) =>
      event.kind === "exit_passed" && event.script === "hiragana");
    const played = new Map<string, string>();
    if (!eligible) return { eligible, materials: [], played };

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
    return { eligible, materials, played };
  }

  view(user: string): FixedListeningView {
    const { eligible, materials, played } = this.#available(user);
    return { eligible, materials: materials.map((material) => {
      const { id, title } = material;
      const version = recordingVersion(material);
      const audio = "/api/regular-listening/audio/" + id + "/" + version;
      return { id, title, version, audio, playedAt: played.get(playbackKey(id, version)) ?? null };
    }) };
  }

  reveal(user: string, materialId: string, version: string): FixedListeningTranscript | null {
    const { materials, played } = this.#available(user);
    const material = materials.find((entry) => entry.id === materialId && recordingVersion(entry) === version);
    if (!material || !played.has(playbackKey(materialId, version))) return null;
    const { text, reading, zh } = material;
    return { text, reading, zh };
  }

  async audio(user: string, materialId: string, version: string): Promise<Uint8Array<ArrayBuffer> | null> {
    const material = this.#available(user).materials.find((entry) => entry.id === materialId && recordingVersion(entry) === version);
    if (!material) return null;
    try {
      const bytes = new Uint8Array(await readFile(resolve("content", material.audio)));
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
  return fixedListening ??= new FixedListening(getDatabase(), studyContentForScope(loadContent(), "trial"));
}
