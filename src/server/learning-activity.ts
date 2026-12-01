import type { DatabaseSync } from "node:sqlite";
import type { LearnerEvent } from "../domain/learner.ts";

export type LearningActivityDay = {
  date: string;
  newItems: number;
  answers: number;
  reviews: number;
  intensity: 0 | 1 | 2 | 3 | 4;
};

export type LearningActivity = {
  today: LearningActivityDay;
  days: LearningActivityDay[];
};

type AnswerRow = {
  session_day: string;
  submitted_at: string | null;
  evidence_json: string | null;
  review_due: number;
};

const dayFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
});

export function studyDay(now: Date) {
  return dayFormatter.format(now);
}

export function ensureLearningActivitySchema(database: DatabaseSync) {
  const columns = database.prepare("PRAGMA table_info(learning_answers)");
  const hasTimestamp = () => columns.all().some(({ name }) => name === "submitted_at");
  if (hasTimestamp()) return;

  database.exec("BEGIN IMMEDIATE");
  try {
    if (!hasTimestamp()) database.exec("ALTER TABLE learning_answers ADD COLUMN submitted_at TEXT");
    database.exec("COMMIT");
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}

function intensity(answers: number): LearningActivityDay["intensity"] {
  if (answers >= 20) return 4;
  if (answers >= 10) return 3;
  if (answers >= 5) return 2;
  return answers > 0 ? 1 : 0;
}

function readActivityDays(database: DatabaseSync, user: string, now: Date, dayCount: number) {
  const today = studyDay(now);
  const nowMs = now.getTime();
  const daysByDate = new Map<string, LearningActivityDay>();
  const cursor = new Date(`${today}T00:00:00Z`);
  cursor.setUTCDate(cursor.getUTCDate() - dayCount + 1);
  for (let index = 0; index < dayCount; index++) {
    const date = cursor.toISOString().slice(0, 10);
    daysByDate.set(date, { date, newItems: 0, answers: 0, reviews: 0, intensity: 0 });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  const firstPractice = new Map<string, string>();
  const answers = database.prepare(`
    SELECT session.day AS session_day, answer.submitted_at, answer.evidence_json, answer.review_due
    FROM learning_answers AS answer JOIN learning_sessions AS session
      ON answer.session_id = session.id AND answer.user_id = session.user_id
    WHERE answer.user_id = ? AND answer.feedback_json IS NOT NULL
  `).iterate(user) as Iterable<AnswerRow>;

  for (const row of answers) {
    const evidence = row.evidence_json ? JSON.parse(row.evidence_json) as LearnerEvent : null;
    const timestamp = row.submitted_at ?? evidence?.ts;
    const submitted = timestamp ? new Date(timestamp) : null;
    if (submitted && submitted.getTime() > nowMs) continue;
    // Older exercises without mastery evidence only have the original session day.
    const date = submitted ? studyDay(submitted) : row.session_day;
    if (date > today) continue;

    const day = daysByDate.get(date);
    if (day) {
      day.answers++;
      if (row.review_due === 1) day.reviews++;
    }

    if (!evidence || evidence.user !== user) continue;
    let learnedItem: string | undefined;
    if ("dim" in evidence && evidence.evidence === "strong" && evidence.outcome !== "hint") {
      learnedItem = evidence.item;
    } else if ("kind" in evidence && evidence.kind === "concept_read") {
      learnedItem = evidence.concept;
    }
    if (!learnedItem) continue;
    const firstDay = firstPractice.get(learnedItem);
    if (!firstDay || date < firstDay) firstPractice.set(learnedItem, date);
  }

  for (const date of firstPractice.values()) {
    const day = daysByDate.get(date);
    if (day) day.newItems++;
  }

  const hasStarterAnswers = database.prepare(
    "SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'starter_study_answers'",
  ).get();
  if (hasStarterAnswers) {
    const starterAnswers = database.prepare(`
      SELECT submitted_at FROM starter_study_answers WHERE user_id = ? AND submitted_at <= ?
    `).iterate(user, now.toISOString()) as Iterable<{ submitted_at: string }>;
    for (const { submitted_at } of starterAnswers) {
      const day = daysByDate.get(studyDay(new Date(submitted_at)));
      if (day) day.answers++;
    }
  }

  const days = [...daysByDate.values()];
  for (const day of days) day.intensity = intensity(day.answers);
  return days;
}

export function readTodayLearningActivity(database: DatabaseSync, user: string, now: Date): LearningActivityDay {
  return readActivityDays(database, user, now, 1)[0];
}

export function readLearningActivity(database: DatabaseSync, user: string, now: Date): LearningActivity {
  const days = readActivityDays(database, user, now, 365);
  return { today: days[days.length - 1], days };
}
