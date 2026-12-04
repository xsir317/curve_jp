import type { DatabaseSync } from "node:sqlite";
import { estimatedKanaStepSeconds, type KanaStep } from "./kana-lesson.ts";
import { kanaAnswerSeconds } from "./kana-study.ts";

export function remainingKanaSeconds(database: DatabaseSync, user: string, day: string, minutes: number) {
  const start = new Date(`${day}T00:00:00+08:00`);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 1);

  const plans = database.prepare(`
    SELECT steps_json FROM learning_sessions WHERE user_id = ? AND day = ? AND mode = 'daily'
  `).all(user, day) as { steps_json: string }[];
  let used = 0;
  for (const { steps_json } of plans) {
    for (const step of JSON.parse(steps_json) as KanaStep[]) used += estimatedKanaStepSeconds(step);
  }

  // Today's regular plans are reserved in full. Exams and older plans count only work actually done today.
  const answered = database.prepare(`
    SELECT session.mode, session.steps_json, json_group_array(answer.question_id) AS question_ids
    FROM learning_answers AS answer JOIN learning_sessions AS session ON session.id = answer.session_id
    WHERE answer.user_id = ? AND (session.mode = 'exit' OR session.day < ?)
      AND coalesce(answer.submitted_at, json_extract(answer.evidence_json, '$.ts')) >= ?
      AND coalesce(answer.submitted_at, json_extract(answer.evidence_json, '$.ts')) < ?
    GROUP BY session.id
  `).all(user, day, start.toISOString(), end.toISOString()) as {
    mode: "daily" | "exit"; steps_json: string; question_ids: string;
  }[];
  for (const { mode, steps_json, question_ids } of answered) {
    const ids = new Set<string>(JSON.parse(question_ids));
    if (mode === "exit") {
      used += ids.size * kanaAnswerSeconds;
    } else {
      for (const step of JSON.parse(steps_json) as KanaStep[]) {
        if (ids.has(step.id)) used += estimatedKanaStepSeconds(step);
      }
    }
  }
  return Math.max(0, Math.floor(minutes * 60) - used);
}
