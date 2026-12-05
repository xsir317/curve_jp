import type { DatabaseSync } from "node:sqlite";
import type { FormalStudyLevel } from "../domain/formal-study.ts";
import { RateLimitError } from "./access-limits.ts";
import { studyDay } from "./learning-activity.ts";

const dailyLimit = 40;
const dayMilliseconds = 86_400_000;

export function formalStudyRemaining(database: DatabaseSync, user: string, now: Date): number {
  const day = studyDay(now);
  const { used } = database.prepare(`
    SELECT
      (SELECT coalesce(sum(new_targets), 0) FROM formal_study_allocations WHERE user_id = ? AND day = ?) +
      (SELECT count(*) FROM formal_study_sessions AS session, json_each(session.plan, '$.steps') AS step
        WHERE session.user_id = ? AND session.scope = 'N5' AND session.day = ? AND json_extract(step.value, '$.step.kind') = 'learn'
          AND NOT EXISTS (SELECT 1 FROM formal_study_allocations WHERE session_id = session.id)) AS used
  `).get(user, day, user, day) as { used: number };
  return Math.max(0, dailyLimit - used);
}

type Reservation = { user: string; now: Date; level: FormalStudyLevel; sessionId: string; count: number };

// Reserve while saving the new session in the same immediate transaction.
export function reserveFormalStudy(database: DatabaseSync, { user, now, level, sessionId, count }: Reservation) {
  if (!Number.isInteger(count) || count < 0) throw new RangeError("新学预留的知识点数量无效。");
  const existing = database.prepare(`
    SELECT user_id, level, new_targets FROM formal_study_allocations WHERE session_id = ?
  `).get(sessionId);
  if (existing) {
    if (existing.user_id !== user || existing.level !== level || existing.new_targets !== count) {
      throw new Error("学习计划已存在不同的额度预留。");
    }
    return;
  }

  const day = studyDay(now);
  if (count > formalStudyRemaining(database, user, now)) {
    const nextDay = Date.parse(`${day}T00:00:00+08:00`) + dayMilliseconds;
    const retryAfter = Math.ceil((nextDay - now.getTime()) / 1000);
    throw new RateLimitError("今天剩余的新学额度不足以开始这节课，明天可以继续。", retryAfter);
  }

  database.prepare(`
    INSERT INTO formal_study_allocations (session_id, user_id, day, level, new_targets) VALUES (?, ?, ?, ?, ?)
  `).run(sessionId, user, day, level, count);
}
