import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { RegularInputLesson, RegularInputPhase, RegularInputState } from "../domain/regular-study.ts";
import { studyDay } from "./learning-activity.ts";
import { regularDaySummary } from "./regular-daily-summary.ts";
import { recordCompletedReading, recordReadingAnswer } from "./regular-material-events.ts";
import type { RegularMaterial } from "./regular-material-scope.ts";

const leaseMs = 4 * 60_000;
const retryMs = 30_000;
const freshMs = 48 * 60 * 60_000;
const recoveryBatchSize = 4;

export type RegularMaterialJob = () => Promise<void>;
export type RegularMaterialPlan = {
  key: string;
  generate: () => Promise<RegularMaterial>;
};
type Dependencies = {
  eligible: (user: string) => boolean;
  plan: (user: string) => RegularMaterialPlan | null;
  clock?: () => Date;
  itemLabel?: (id: string) => string | undefined;
};
type Active = { id: string; payload: string; answers: string };
type Queued = {
  id: string;
  phase: "generating" | "ready" | "failed";
  available_until: number;
  range_key: string;
  lease_token: string | null;
};

function state(phase: RegularInputPhase, lesson: RegularInputLesson | null = null): RegularInputState {
  return { phase, lesson };
}

function unpack(row: Active) {
  return { material: JSON.parse(row.payload) as RegularMaterial, answers: JSON.parse(row.answers) as string[] };
}

function publicLesson(row: Active): RegularInputLesson {
  const { material, answers } = unpack(row);
  const comprehension = material.comprehension.map(({ prompt, options, answerId }, index) => ({
    prompt, options,
    ...(answers[index] && { selected: answers[index], correct: answers[index] === answerId, correctOption: answerId }),
  }));
  const practiced = answers.length === comprehension.length;
  return {
    id: row.id, kind: material.kind, step: practiced ? "practice" : "read",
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
    return this.#db.prepare(`SELECT id, payload, answers FROM regular_materials WHERE user_id = ? AND phase = 'active'`)
      .get(user) as Active | undefined;
  }

  #queue(user: string) {
    return this.#db.prepare(`SELECT id, phase, available_until, range_key, lease_token FROM regular_materials
      WHERE user_id = ? AND phase IN ('generating', 'ready', 'failed')`).get(user) as Queued | undefined;
  }

  #completed(user: string, day: string) {
    return this.#db.prepare(`SELECT id FROM regular_materials
      WHERE user_id = ? AND phase = 'completed' AND completed_day = ?`).get(user, day) as { id: string } | undefined;
  }

  #lesson(user: string, id: string) {
    const existing = this.#deps.eligible(user) && this.#active(user);
    if (!existing || existing.id !== id) throw new RegularMaterialError("请打开当前阅读课。");
    return existing;
  }

  view(user: string): RegularInputState {
    if (!this.#deps.eligible(user)) return state("locked");
    const active = this.#active(user);
    if (active) return state("active", publicLesson(active));
    const date = this.#clock();
    const day = studyDay(date);
    const completed = this.#completed(user, day);
    if (completed) return { phase: "done", lesson: null,
      summary: regularDaySummary(this.#db, user, completed.id, day, this.#deps.itemLabel) };
    const plan = this.#deps.plan(user);
    if (!plan) return state("unavailable");
    const queued = this.#queue(user);
    if (!queued || queued.range_key !== plan.key) return state("idle");
    if (queued.phase === "generating") return state("preparing");
    if (queued.phase === "failed") return state("failed");
    return state(queued.available_until > date.getTime() ? "ready" : "idle");
  }

  #reserve(user: string): RegularMaterialJob | null {
    const plan = this.#deps.plan(user);
    if (!plan) return null;
    const time = this.#clock().getTime();
    const previous = this.#queue(user);
    if (previous?.phase === "generating") {
      if (previous.range_key !== plan.key) {
        this.#db.prepare("UPDATE regular_materials SET range_key = ? WHERE id = ?").run(plan.key, previous.id);
      }
      return previous.lease_token !== null && previous.available_until <= time
        ? () => this.#generate(user, previous.id) : null;
    }
    if (previous?.range_key === plan.key && previous.available_until > time) return null;
    if (previous) this.#db.prepare("DELETE FROM regular_materials WHERE id = ?").run(previous.id);
    const id = randomUUID();
    this.#db.prepare(`INSERT INTO regular_materials (id, user_id, phase, range_key, available_until)
      VALUES (?, ?, 'generating', ?, ?)`).run(id, user, plan.key, time + leaseMs);
    return () => this.#generate(user, id);
  }

  #currentPlan(user: string) {
    return this.#deps.eligible(user) && !this.#active(user) ? this.#deps.plan(user) : null;
  }

  async #generate(user: string, id: string) {
    const claim = this.#write(() => {
      const now = this.#clock().getTime();
      const pending = this.#db.prepare(`SELECT 1 FROM regular_materials
        WHERE id = ? AND user_id = ? AND phase = 'generating' AND (lease_token IS NULL OR available_until <= ?)`).get(id, user, now);
      if (!pending) return null;
      const plan = this.#currentPlan(user);
      if (!plan) {
        this.#db.prepare("DELETE FROM regular_materials WHERE id = ?").run(id);
        return null;
      }
      const token = randomUUID();
      this.#db.prepare("UPDATE regular_materials SET lease_token = ?, available_until = ?, range_key = ? WHERE id = ?")
        .run(token, now + leaseMs, plan.key, id);
      return { token, plan };
    });
    if (!claim) return;
    const { token, plan } = claim;
    let material: RegularMaterial | undefined;
    try {
      material = await plan.generate();
    } catch {
      // Record the failure only if this worker still owns the task.
    }

    this.#write(() => {
      const now = this.#clock().getTime();
      const owned = this.#db.prepare(`SELECT 1 FROM regular_materials WHERE id = ? AND lease_token = ?
        AND phase = 'generating' AND available_until > ?`).get(id, token, now);
      if (!owned) return;
      const current = this.#currentPlan(user);
      if (!current) {
        this.#db.prepare("DELETE FROM regular_materials WHERE id = ?").run(id);
      } else if (current.key !== plan.key) {
        this.#db.prepare("UPDATE regular_materials SET range_key = ?, available_until = ?, lease_token = NULL WHERE id = ?")
          .run(current.key, now + leaseMs, id);
      } else {
        this.#db.prepare("UPDATE regular_materials SET phase = ?, available_until = ?, lease_token = NULL, payload = ? WHERE id = ?")
          .run(material ? "ready" : "failed", now + (material ? freshMs : retryMs), material ? JSON.stringify(material) : null, id);
      }
    });
  }

  async resumePending(): Promise<void> {
    const pending = this.#db.prepare(`SELECT id, user_id FROM regular_materials
      WHERE phase IN ('generating', 'ready', 'failed') AND phase = 'generating'
        AND (lease_token IS NULL OR available_until <= ?)
      ORDER BY available_until, rowid LIMIT ?`).all(this.#clock().getTime(), recoveryBatchSize) as { id: string; user_id: string }[];
    for (const { id, user_id } of pending) {
      await this.#generate(user_id, id);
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
    // Keep the previous client action usable when it resumes an open preview tab.
    return state("active", publicLesson(this.#lesson(user, id)));
  }

  answer(user: string, id: string, index: number, optionId: string) {
    return this.#write(() => {
      const lesson = this.#lesson(user, id);
      const { material, answers } = unpack(lesson);
      if (answers[index]) return this.view(user);
      if (index !== answers.length || !material.comprehension[index]?.options.some((option) => option.id === optionId)) {
        throw new RegularMaterialError("请回答当前理解题。");
      }
      const date = this.#clock();
      answers.push(optionId);
      this.#db.prepare("UPDATE regular_materials SET answers = ? WHERE id = ?").run(JSON.stringify(answers), id);
      recordReadingAnswer(this.#db, { userId: user, materialId: id, occurredAt: date.toISOString(), day: studyDay(date) },
        material, index, optionId);
      return this.view(user);
    });
  }

  complete(user: string, id: string): RegularMaterialJob | null {
    return this.#write(() => {
      if (this.#deps.eligible(user) && this.#db.prepare(`SELECT 1 FROM regular_materials
        WHERE user_id = ? AND id = ? AND phase = 'completed'`).get(user, id)) return null;
      const lesson = this.#lesson(user, id);
      const { material, answers } = unpack(lesson);
      if (answers.length !== material.comprehension.length) throw new RegularMaterialError("请先完成理解题。");
      const date = this.#clock();
      const day = studyDay(date);
      this.#db.prepare("UPDATE regular_materials SET phase = 'completed', completed_day = ? WHERE id = ?")
        .run(day, id);
      recordCompletedReading(this.#db, { userId: user, materialId: id, occurredAt: date.toISOString(), day }, material);
      return this.#reserve(user);
    });
  }
}
