import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { RegularInputLesson, RegularInputPhase, RegularInputState } from "../domain/regular-study.ts";
import { studyDay } from "./learning-activity.ts";
import type { RegularMaterial } from "./regular-material-scope.ts";

const leaseMs = 4 * 60_000;
const retryMs = 30_000;
const freshMs = 48 * 60 * 60_000;

export type RegularMaterialJob = () => Promise<void>;
export type RegularMaterialPlan = {
  key: string;
  generate: () => Promise<{ material: RegularMaterial; audio: Uint8Array }>;
};
type Dependencies = {
  eligible: (user: string) => boolean;
  plan: (user: string) => RegularMaterialPlan | null;
  clock?: () => Date;
};
type Active = { id: string; payload: string; visible: number; answers: string };
type Queued = { id: string; phase: "generating" | "ready" | "failed"; available_until: number; range_key: string };

function state(phase: RegularInputPhase, lesson: RegularInputLesson | null = null): RegularInputState {
  return { phase, lesson };
}

function unpack(row: Active) {
  return { material: JSON.parse(row.payload) as RegularMaterial, answers: JSON.parse(row.answers) as string[] };
}

function publicLesson(row: Active): RegularInputLesson {
  const audio = `/api/regular-material/audio/${row.id}`;
  if (!row.visible) return { id: row.id, audio, step: "listen" };
  const { material, answers } = unpack(row);
  const comprehension = material.comprehension.map(({ prompt, options, answerId }, index) => ({
    prompt, options,
    ...(answers[index] && { selected: answers[index], correct: answers[index] === answerId, correctOption: answerId }),
  }));
  const practiced = answers.length === comprehension.length;
  return {
    id: row.id, audio, kind: material.kind, step: practiced ? "practice" : "read",
    lines: material.lines.map(({ text, reading }) => ({ text, reading })), comprehension,
    ...(practiced && { productionPrompt: material.production.prompt }),
  };
}

export class RegularMaterialError extends Error {}

export class RegularMaterialService {
  readonly #db: DatabaseSync;
  readonly #deps: Dependencies;
  readonly #clock: () => Date;

  constructor(database: DatabaseSync, dependencies: Dependencies) {
    this.#db = database;
    this.#deps = dependencies;
    this.#clock = dependencies.clock ?? (() => new Date());
  }

  #write<T>(operation: () => T): T {
    this.#db.exec("BEGIN IMMEDIATE");
    try {
      const result = operation();
      this.#db.exec("COMMIT");
      return result;
    } catch (error) {
      this.#db.exec("ROLLBACK");
      throw error;
    }
  }

  #active(user: string) {
    return this.#db.prepare(`SELECT id, payload, visible, answers FROM regular_materials WHERE user_id = ? AND phase = 'active'`)
      .get(user) as Active | undefined;
  }

  #queue(user: string) {
    return this.#db.prepare(`SELECT id, phase, available_until, range_key FROM regular_materials
      WHERE user_id = ? AND phase IN ('generating', 'ready', 'failed')`).get(user) as Queued | undefined;
  }

  #hasCompleted(user: string, date: Date) {
    return Boolean(this.#db.prepare(`SELECT 1 FROM regular_materials
      WHERE user_id = ? AND phase = 'completed' AND completed_day = ?`).get(user, studyDay(date)));
  }

  #lesson(user: string, id: string) {
    const existing = this.#deps.eligible(user) && this.#active(user);
    if (!existing || existing.id !== id) throw new RegularMaterialError("请打开当前听读课。");
    return existing;
  }

  view(user: string): RegularInputState {
    if (!this.#deps.eligible(user)) return state("locked");
    const active = this.#active(user);
    if (active) return state("active", publicLesson(active));
    const date = this.#clock();
    if (this.#hasCompleted(user, date)) return state("done");
    const plan = this.#deps.plan(user);
    if (!plan) return state("unavailable");
    const queued = this.#queue(user);
    if (!queued || queued.range_key !== plan.key) return state("idle");
    if (queued.phase === "failed") return state("failed");
    if (queued.available_until <= date.getTime()) return state("idle");
    return state(queued.phase === "ready" ? "ready" : "preparing");
  }

  #reserve(user: string): RegularMaterialJob | null {
    const plan = this.#deps.plan(user);
    if (!plan) return null;
    const time = this.#clock().getTime();
    const previous = this.#queue(user);
    if (previous?.range_key === plan.key && previous.available_until > time) return null;
    if (previous) this.#db.prepare("DELETE FROM regular_materials WHERE id = ?").run(previous.id);
    const id = randomUUID();
    const token = randomUUID();
    this.#db.prepare(`INSERT INTO regular_materials (id, user_id, phase, range_key, lease_token, available_until)
      VALUES (?, ?, 'generating', ?, ?, ?)`).run(id, user, plan.key, token, time + leaseMs);
    return () => this.#generate(user, id, token, plan);
  }

  async #generate(user: string, id: string, token: string, plan: RegularMaterialPlan) {
    const exists = () => this.#db.prepare(`SELECT 1 FROM regular_materials
      WHERE id = ? AND lease_token = ? AND phase = 'generating' AND available_until > ?`).get(id, token, this.#clock().getTime());
    try {
      if (!exists()) return;
      if (!this.#deps.eligible(user) || this.#deps.plan(user)?.key !== plan.key) {
        this.#db.prepare(`DELETE FROM regular_materials WHERE id = ? AND lease_token = ?`).run(id, token);
        return;
      }
      const { material, audio } = await plan.generate();
      if (!audio.length) throw new Error("录音为空。");
      if (!this.#deps.eligible(user) || this.#deps.plan(user)?.key !== plan.key) {
        this.#db.prepare(`DELETE FROM regular_materials WHERE id = ? AND lease_token = ?`).run(id, token);
        return;
      }
      const now = this.#clock().getTime();
      this.#db.prepare(`UPDATE regular_materials SET phase = 'ready', lease_token = NULL, available_until = ?, payload = ?, audio = ?
        WHERE id = ? AND lease_token = ? AND phase = 'generating' AND available_until > ?`)
        .run(now + freshMs, JSON.stringify(material), audio, id, token, now);
    } catch {
      this.#db.prepare(`UPDATE regular_materials SET phase = 'failed', lease_token = NULL, available_until = ?
        WHERE id = ? AND lease_token = ? AND phase = 'generating'`).run(this.#clock().getTime() + retryMs, id, token);
    }
  }

  prepare(user: string): RegularMaterialJob | null {
    return this.#write(() => {
      if (!this.#deps.eligible(user) || this.#active(user)) return null;
      return this.#reserve(user);
    });
  }

  start(user: string) {
    return this.#write(() => {
      const current = this.view(user);
      if (current.phase !== "ready") return current;
      const queued = this.#queue(user);
      if (!queued) return state("idle");
      this.#db.prepare("UPDATE regular_materials SET phase = 'active' WHERE id = ? AND phase = 'ready'").run(queued.id);
      return this.view(user);
    });
  }

  showText(user: string, id: string) {
    return this.#write(() => {
      const lesson = this.#lesson(user, id);
      if (!lesson.visible) this.#db.prepare("UPDATE regular_materials SET visible = 1 WHERE id = ?").run(id);
      return this.view(user);
    });
  }

  answer(user: string, id: string, index: number, optionId: string) {
    return this.#write(() => {
      const lesson = this.#lesson(user, id);
      if (!lesson.visible) throw new RegularMaterialError("请先打开材料正文。");
      const { material, answers } = unpack(lesson);
      if (answers[index]) return this.view(user);
      if (index !== answers.length || !material.comprehension[index]?.options.some((option) => option.id === optionId)) {
        throw new RegularMaterialError("请回答当前理解题。");
      }
      answers.push(optionId);
      this.#db.prepare("UPDATE regular_materials SET answers = ? WHERE id = ?").run(JSON.stringify(answers), id);
      return this.view(user);
    });
  }

  complete(user: string, id: string): RegularMaterialJob | null {
    const completed = this.#write(() => {
      if (this.#deps.eligible(user) && this.#db.prepare(`SELECT 1 FROM regular_materials
        WHERE user_id = ? AND id = ? AND phase = 'completed'`).get(user, id)) return false;
      const lesson = this.#lesson(user, id);
      const { material, answers } = unpack(lesson);
      if (answers.length !== material.comprehension.length) throw new RegularMaterialError("请先完成理解题。");
      this.#db.prepare("UPDATE regular_materials SET phase = 'completed', completed_day = ? WHERE id = ?")
        .run(studyDay(this.#clock()), id);
      return true;
    });
    return completed ? async () => { await this.prepare(user)?.(); } : null;
  }

  audio(user: string, id: string) {
    if (!this.#deps.eligible(user)) return null;
    const row = this.#db.prepare("SELECT audio FROM regular_materials WHERE user_id = ? AND id = ? AND phase = 'active'")
      .get(user, id) as { audio: Uint8Array } | undefined;
    return row?.audio ?? null;
  }
}
