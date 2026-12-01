import type { DatabaseSync } from "node:sqlite";
import { EventSchema, type LearnerEvent } from "../domain/learner.ts";

type AttemptSource = "kana" | "starter";
type Milestone = "exit_passed" | "starter_completed";
type StarterStage = "dictation" | "substitution";
type EvidenceStrength = "strong" | "weak";
type KanaQuestionKind = "read" | "listen" | "contrast" | "word" | "exit";

export type StarterSentenceEvidence = {
  strength: "weak";
  lessonId: string;
  stage: StarterStage;
  materialId: string;
  materialVersion: string;
  itemIds: string[];
};

type EventPosition = {
  seq: number;
  userId: string;
  occurredAt: string | null;
  day: string | null;
};

export type LearnerAttemptEvent = EventPosition & {
  kind: "attempt";
  source: AttemptSource;
  attemptId: string;
  correct: boolean | null;
  responseMs: number | null;
  reviewDue: boolean;
  strength: EvidenceStrength | null;
  evidence: LearnerEvent | null;
  sentence: StarterSentenceEvidence | null;
  sessionId: string | null;
  questionKind: KanaQuestionKind | null;
  lessonId: string | null;
  stage: StarterStage | null;
};

export type LearnerMilestoneEvent = EventPosition & { kind: Milestone; targetId: string };
export type LearnerLogEvent = LearnerAttemptEvent | LearnerMilestoneEvent;

type AttemptWrite = {
  userId: string;
  source: AttemptSource;
  attemptId: string;
  occurredAt: string;
  responseMs: number | null;
  correct: boolean;
  reviewDue?: boolean;
  evidence?: LearnerEvent | null;
  sentence?: StarterSentenceEvidence;
  kana?: { sessionId: string; questionKind: KanaQuestionKind };
};

type MilestoneWrite = { userId: string; kind: Milestone; targetId: string; occurredAt: string };

type EventRow = {
  seq: number;
  user_id: string;
  kind: LearnerLogEvent["kind"];
  source: AttemptSource;
  target_id: string;
  occurred_at: string | null;
  day: string | null;
  correct: number | null;
  response_ms: number | null;
  review_due: number;
  strength: EvidenceStrength | null;
  evidence_json: string | null;
  sentence_json: string | null;
  session_id: string | null;
  question_kind: KanaQuestionKind | null;
  lesson_id: string | null;
  stage: StarterStage | null;
};

const keepFirstWrite = "ON CONFLICT(user_id, kind, source, target_id) DO NOTHING";

export function ensureLearnerEventLog(database: DatabaseSync) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS learner_event_log (
      seq INTEGER PRIMARY KEY,
      user_id TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('attempt', 'exit_passed', 'starter_completed')),
      source TEXT NOT NULL CHECK (source IN ('kana', 'starter')),
      target_id TEXT NOT NULL,
      occurred_at TEXT,
      day TEXT,
      correct INTEGER CHECK (correct IN (0, 1)),
      response_ms INTEGER,
      review_due INTEGER NOT NULL DEFAULT 0 CHECK (review_due IN (0, 1)),
      strength TEXT CHECK (strength IN ('strong', 'weak')),
      evidence_json TEXT,
      sentence_json TEXT,
      session_id TEXT,
      question_kind TEXT CHECK (question_kind IN ('read', 'listen', 'contrast', 'word', 'exit')),
      lesson_id TEXT,
      stage TEXT CHECK (stage IN ('dictation', 'substitution')),
      UNIQUE (user_id, kind, source, target_id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS learner_event_log_user_seq ON learner_event_log(user_id, seq);
  `);
}

export function starterAttemptId(lessonId: string, version: number) {
  return `${lessonId}:${version}`;
}

export function appendLearnerAttempt(database: DatabaseSync, input: AttemptWrite) {
  const {
    userId, source, attemptId, occurredAt, responseMs, correct, reviewDue, evidence, sentence, kana,
  } = input;
  const strength = source === "starter" ? "weak" : evidence && "evidence" in evidence ? evidence.evidence : null;
  database.prepare(`
    INSERT INTO learner_event_log
      (user_id, kind, source, target_id, occurred_at, correct, response_ms, review_due, strength,
       evidence_json, sentence_json, session_id, question_kind, lesson_id, stage)
    VALUES (?, 'attempt', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ${keepFirstWrite}
  `).run(userId, source, attemptId, occurredAt, Number(correct), responseMs, Number(Boolean(reviewDue)), strength,
    evidence ? JSON.stringify(evidence) : null, sentence ? JSON.stringify(sentence) : null,
    kana?.sessionId ?? null, kana?.questionKind ?? null, sentence?.lessonId ?? null, sentence?.stage ?? null);
}

export function appendLearnerMilestone(database: DatabaseSync, { userId, kind, targetId, occurredAt }: MilestoneWrite) {
  const source = kind === "exit_passed" ? "kana" : "starter";
  database.prepare(`
    INSERT INTO learner_event_log (user_id, kind, source, target_id, occurred_at)
    VALUES (?, ?, ?, ?, ?)
    ${keepFirstWrite}
  `).run(userId, kind, source, targetId, occurredAt);
}

export function readLearnerEvents(database: DatabaseSync, userId: string): LearnerLogEvent[] {
  const rows = database.prepare("SELECT * FROM learner_event_log WHERE user_id = ? ORDER BY seq").all(userId) as EventRow[];
  return rows.map((row) => {
    const position = { seq: row.seq, userId: row.user_id, occurredAt: row.occurred_at, day: row.day };
    if (row.kind !== "attempt") return { ...position, kind: row.kind, targetId: row.target_id };
    return {
      ...position, kind: row.kind, source: row.source, attemptId: row.target_id,
      correct: row.correct === null ? null : row.correct === 1,
      responseMs: row.response_ms, reviewDue: row.review_due === 1, strength: row.strength,
      evidence: row.evidence_json ? EventSchema.parse(JSON.parse(row.evidence_json)) : null,
      sentence: row.sentence_json ? JSON.parse(row.sentence_json) as StarterSentenceEvidence : null,
      sessionId: row.session_id, questionKind: row.question_kind,
      lessonId: row.lesson_id, stage: row.stage,
    };
  });
}

export function readLearnerEvidence(database: DatabaseSync, userId: string): LearnerEvent[] {
  const rows = database.prepare(`
    SELECT evidence_json FROM learner_event_log WHERE user_id = ? AND evidence_json IS NOT NULL ORDER BY seq
  `).all(userId) as { evidence_json: string }[];
  return rows.map(({ evidence_json }) => EventSchema.parse(JSON.parse(evidence_json)));
}

function columns(database: DatabaseSync, table: string) {
  return new Set(database.prepare("SELECT name FROM pragma_table_info(?)").all(table).map(({ name }) => name));
}

export function catchUpLearnerEvents(database: DatabaseSync) {
  ensureLearnerEventLog(database);
  const kanaAnswers = columns(database, "learning_answers");
  const kanaSessions = columns(database, "learning_sessions");
  if (kanaAnswers.size && kanaSessions.size) {
    const submittedAt = kanaAnswers.has("submitted_at") ? "answer.submitted_at" : "NULL";
    const timestamp = `COALESCE(${submittedAt}, json_extract(answer.evidence_json, '$.ts'))`;
    const isExit = kanaSessions.has("mode") ? "session.mode = 'exit'" : "false";
    database.exec(`
      INSERT INTO learner_event_log
        (user_id, kind, source, target_id, occurred_at, day, correct, response_ms, review_due, strength,
         evidence_json, session_id, question_kind)
      SELECT answer.user_id, 'attempt', 'kana', answer.question_id, ${timestamp}, session.day,
        json_extract(answer.feedback_json, '$.correct'), answer.response_ms, answer.review_due,
        json_extract(answer.evidence_json, '$.evidence'), answer.evidence_json, session.id,
        CASE
          WHEN ${isExit} THEN 'exit'
          WHEN json_extract(answer.evidence_json, '$.dim') = '认读' THEN 'read'
          WHEN json_extract(answer.evidence_json, '$.dim') = '听辨' THEN 'listen'
          WHEN json_extract(answer.evidence_json, '$.kind') = 'concept_read' THEN 'contrast'
        END
      FROM learning_answers AS answer JOIN learning_sessions AS session
        ON session.id = answer.session_id AND session.user_id = answer.user_id
      WHERE answer.feedback_json IS NOT NULL OR answer.evidence_json IS NOT NULL
      ORDER BY answer.seq
      ${keepFirstWrite};
    `);
    if (kanaSessions.has("exit_passed") && kanaSessions.has("mode")) {
      database.exec(`
        INSERT INTO learner_event_log (user_id, kind, source, target_id, occurred_at, day)
        SELECT session.user_id, 'exit_passed', 'kana', session.id,
          (SELECT ${timestamp}
           FROM learning_answers AS answer
           WHERE answer.session_id = session.id AND answer.user_id = session.user_id
             AND answer.feedback_json IS NOT NULL
           ORDER BY answer.seq DESC LIMIT 1), session.day
        FROM learning_sessions AS session
        WHERE session.mode = 'exit' AND session.exit_passed = 1
        ${keepFirstWrite};
      `);
    }
  }

  const starterAnswers = columns(database, "starter_study_answers");
  if (starterAnswers.size) {
    const responseMs = starterAnswers.has("response_ms") ? "response_ms" : "NULL";
    database.exec(`
      INSERT INTO learner_event_log
        (user_id, kind, source, target_id, occurred_at, correct, response_ms, strength, lesson_id, stage)
      SELECT user_id, 'attempt', 'starter', lesson_id || ':' || version, submitted_at,
        correct, ${responseMs}, 'weak', lesson_id, kind
      FROM starter_study_answers
      WHERE true
      ORDER BY rowid
      ${keepFirstWrite};
    `);
  }
  if (columns(database, "starter_study_progress").size) {
    // Legacy completion was saved in a later action than the last submission and has no recorded timestamp.
    database.exec(`
      INSERT INTO learner_event_log (user_id, kind, source, target_id)
      SELECT user_id, 'starter_completed', 'starter', lesson_id
      FROM starter_study_progress
      WHERE stage = 'complete'
      ${keepFirstWrite};
    `);
  }
}
