import { statSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { loadContent, type ContentCatalog } from "../content/load.ts";
import { KanaAudio, KanaAudioRefSchema } from "./kana-audio.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function prepareAudioRollback(database: DatabaseSync, catalog: ContentCatalog) {
  const audio = new KanaAudio(catalog);
  database.exec("BEGIN IMMEDIATE");
  try {
    const sessions = database.prepare("SELECT id, steps_json FROM learning_sessions ORDER BY rowid").all() as {
      id: string;
      steps_json: string;
    }[];
    const save = database.prepare("UPDATE learning_sessions SET steps_json = ? WHERE id = ?");
    let sessionsUpdated = 0;
    let stepsUpdated = 0;
    for (const { id, steps_json } of sessions) {
      const steps: unknown = JSON.parse(steps_json);
      if (!Array.isArray(steps)) throw new Error(`课次 ${id} 的步骤快照格式无效`);
      let changed = false;
      for (const [index, step] of steps.entries()) {
        if (!isRecord(step) || !Object.hasOwn(step, "audioRef")) continue;
        const ref = KanaAudioRefSchema.safeParse(step.audioRef);
        const fields = ref.success ? audio.rollbackFields(ref.data) : null;
        if (!fields) throw new Error(`课次 ${id} 的第 ${index + 1} 步无法解析音频引用`);
        if (step.asset === fields.asset && step.trialAsset === fields.trialAsset) continue;
        step.asset = fields.asset;
        if (fields.trialAsset) step.trialAsset = fields.trialAsset;
        else delete step.trialAsset;
        changed = true;
        stepsUpdated += 1;
      }
      if (changed) {
        save.run(JSON.stringify(steps), id);
        sessionsUpdated += 1;
      }
    }
    database.exec("COMMIT");
    return { sessionsUpdated, stepsUpdated };
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}

if (import.meta.main) {
  try {
    const [path, ...extra] = process.argv.slice(2);
    if (!path || extra.length) throw new Error("使用 npm run db:prepare-audio-rollback -- <数据库路径>");
    const filename = resolve(path);
    if (!statSync(filename).isFile()) throw new Error("需要已有的 SQLite 数据库文件");
    const database = new DatabaseSync(filename, { timeout: 5000 });
    try {
      console.log(JSON.stringify(prepareAudioRollback(database, loadContent())));
    } finally {
      database.close();
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
