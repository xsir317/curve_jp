import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { loadContent, type ContentCatalog } from "../content/load.ts";
import { resolveContentScope, studyContentForScope } from "../content/release-scope.ts";
import type { StarterReplayItem, StarterReplayState } from "../domain/study.ts";
import { getDatabase } from "./database.ts";
import { starterPlaybackEventPrefix } from "./learner-events.ts";
import { createStarterAudioLookup } from "./starter-study.ts";

type Dialogue = Omit<StarterReplayItem, "playedAt"> & { version: string };

export class StarterReplayError extends Error {}

export class StarterReplay {
  readonly #database: DatabaseSync;
  readonly #clock: () => Date;
  readonly #dialogues: Map<string, Dialogue>;

  constructor(database: DatabaseSync, catalog: ContentCatalog, clock: () => Date = () => new Date()) {
    this.#database = database;
    this.#clock = clock;
    const materials = new Map(catalog.materials.map(({ id, audio }) => [id, audio]));
    const audioUrl = createStarterAudioLookup();
    this.#dialogues = new Map(catalog.starterLessons.map(({ id, title, dialogue }) => {
      const audio = dialogue.map((material) => {
        const file = materials.get(material);
        if (!file) throw new Error(`起步课对话缺少音频 ${material}`);
        return audioUrl(file);
      });
      const version = createHash("sha256").update(JSON.stringify([id, dialogue, audio])).digest("hex");
      return [id, { lessonId: id, title, audio, version }];
    }));
  }

  record(user: string, lessonId: string, heardAudio: string[]) {
    const dialogue = this.#dialogues.get(lessonId);
    if (!dialogue || dialogue.audio.length !== heardAudio.length || dialogue.audio.some((file, index) => file !== heardAudio[index])) {
      throw new StarterReplayError("这段对话的录音已经更新。");
    }
    const started = this.#database.prepare("SELECT 1 FROM starter_study_progress WHERE user_id = ? AND lesson_id = ?")
      .get(user, lessonId);
    if (!started) throw new StarterReplayError("请先打开这节起步课。");
    // Keep writing the previous table so an older image can replay the same dialogue.
    this.#database.prepare(`
      INSERT INTO learner_event_log (user_id, kind, source, target_id, occurred_at, lesson_id, content_version)
      VALUES (?, 'attempt', 'starter', ?, ?, ?, ?)
      ON CONFLICT (user_id, kind, source, target_id) DO NOTHING
    `).run(user, starterPlaybackEventPrefix + dialogue.version, this.#clock().toISOString(), lessonId, dialogue.version);
  }

  view(user: string): StarterReplayState {
    const rows = this.#database.prepare(`
      SELECT json_extract(payload_json, '$.lessonId') AS lesson_id,
        json_extract(payload_json, '$.contentVersion') AS content_version, occurred_at
      FROM learner_event_log_v2
      WHERE user_id = ? AND kind = 'starter_dialogue_played' AND source = 'starter'
        AND occurred_at IS NOT NULL AND occurred_at <= ?
      ORDER BY occurred_at, seq
    `).all(user, this.#clock().toISOString()) as {
      lesson_id: string; content_version: string; occurred_at: string;
    }[];
    const replays = rows.flatMap(({ lesson_id, content_version, occurred_at }): StarterReplayItem[] => {
      const dialogue = this.#dialogues.get(lesson_id);
      if (!dialogue || dialogue.version !== content_version) return [];
      const { lessonId, title, audio } = dialogue;
      return [{ lessonId, title, audio, playedAt: occurred_at }];
    });
    return { replays };
  }
}

let replay: StarterReplay | undefined;

export function getStarterReplay() {
  return replay ??= new StarterReplay(getDatabase(), studyContentForScope(loadContent(), resolveContentScope()));
}
