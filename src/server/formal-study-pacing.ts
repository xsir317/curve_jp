import type { DatabaseSync } from "node:sqlite";
import type { FormalStudyLevel } from "../domain/formal-study.ts";
import { dailyFormalStudyCeiling, initialFormalStudyLimit } from "./formal-study-quota.ts";
import { studyDay } from "./learning-activity.ts";

// Peak 30-day review load from the N2 simulation (mean, P95), at 5%, 10%, and 13% error.
const baseline = [
  [[23.7, 29], [37.8, 46], [52.5, 63]],
  [[33.9, 40], [51.0, 60], [67.5, 79]],
  [[36.6, 46], [55.8, 67], [73.5, 86]],
  [[43.2, 50], [64.8, 76], [84.3, 97]],
  [[50.7, 58], [74.1, 86], [95.1, 110]],
] as const;

function reviewLoad(target: number, errorRate: number, stat: 0 | 1) {
  const row = (index: number) => {
    const values = baseline[index];
    const lower = errorRate <= 0.1 ? 0 : 1;
    const fraction = lower === 0 ? Math.max(0, (errorRate - 0.05) / 0.05) : (errorRate - 0.1) / 0.03;
    return values[lower][stat] + fraction * (values[lower === 0 ? 1 : 2][stat] - values[lower][stat]);
  };
  if (target <= 4) return target / 4 * row(0);
  if (target >= 12) return target / 12 * row(4);
  const index = Math.floor((target - 4) / 2);
  return row(index) + ((target - 4) % 2) / 2 * (row(index + 1) - row(index));
}

type PacingEstimates = { minutes: number; newSeconds: number; reviewSeconds: number; errorRate: number };

export function adaptiveFormalStudyLimit({ minutes, newSeconds, reviewSeconds, errorRate }: PacingEstimates) {
  for (let target = dailyFormalStudyCeiling; target > 0; target--) {
    const teaching = target * newSeconds;
    if (teaching + reviewLoad(target, errorRate, 0) * reviewSeconds <= minutes * 60 &&
        teaching + reviewLoad(target, errorRate, 1) * reviewSeconds <= minutes * 66) return target;
  }
  return 0;
}

export function weeklyFormalStudyLimit(database: DatabaseSync, user: string, level: FormalStudyLevel, now: Date, minutes: number) {
  const current = new Date(`${studyDay(now)}T00:00:00Z`);
  current.setUTCDate(current.getUTCDate() - (current.getUTCDay() + 6) % 7);
  const week = current.toISOString().slice(0, 10);
  const stats = database.prepare(`
    WITH recent_days AS (
      SELECT DISTINCT day FROM learner_event_log_v2 WHERE user_id = ? AND source = ? AND day < ?
        AND ((kind = 'attempt' AND json_extract(payload_json, '$.timing') = 'foreground') OR kind = 'study_step_timed')
      ORDER BY day DESC LIMIT 28
    ), events AS (
      SELECT day, kind,
        json_extract(payload_json, '$.newTarget') AS new_target,
        CASE WHEN kind = 'attempt' THEN json_extract(payload_json, '$.reviewDue')
          ELSE json_extract(payload_json, '$.mode') = 'review' END AS review,
        json_extract(payload_json, '$.strength') AS strength, json_extract(payload_json, '$.correct') AS correct,
        min(180000, CASE WHEN kind = 'attempt' THEN json_extract(payload_json, '$.responseMs')
          ELSE json_extract(payload_json, '$.foregroundMs') END) AS active_ms
      FROM learner_event_log_v2 WHERE user_id = ? AND source = ? AND day IN (SELECT day FROM recent_days)
        AND ((kind = 'attempt' AND json_extract(payload_json, '$.timing') = 'foreground') OR kind = 'study_step_timed')
    )
    SELECT count(DISTINCT day) AS days, count(*) FILTER (WHERE new_target = 1) AS targets,
      count(*) FILTER (WHERE review AND kind = 'attempt') AS reviews,
      count(*) FILTER (WHERE review AND strength = 'strong') AS independent,
      count(*) FILTER (WHERE review AND strength = 'strong' AND correct = 0) AS errors,
      coalesce(sum(active_ms) FILTER (WHERE review), 0) AS review_ms,
      coalesce(sum(active_ms) FILTER (WHERE NOT review), 0) AS new_ms
    FROM events
  `).get(user, `${level.toLowerCase()}-study`, week, user, `${level.toLowerCase()}-study`) as {
    days: number; targets: number; reviews: number; independent: number; errors: number; review_ms: number; new_ms: number;
  };
  if (stats.days < 3 || stats.targets < 10 || stats.independent < 20 || !stats.new_ms || !stats.review_ms) {
    return initialFormalStudyLimit(minutes);
  }
  return adaptiveFormalStudyLimit({ minutes, errorRate: stats.errors / stats.independent,
    newSeconds: stats.new_ms / stats.targets / 1000, reviewSeconds: stats.review_ms / stats.reviews / 1000 });
}
