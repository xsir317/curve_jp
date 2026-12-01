import type { DatabaseSync } from "node:sqlite";
import { EventSchema, type LearnerEvent } from "../domain/learner.ts";
import type { KanaScript } from "./kana-study.ts";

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
  contentVersion: string | null;
  audioVersions: string[];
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
  starterLessonId?: string;
  kana?: { sessionId: string; questionKind: KanaQuestionKind };
  contentVersion?: string;
  audioVersions?: string[];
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
  content_version: string | null;
  audio_versions_json: string | null;
};

const keepFirstWrite = "ON CONFLICT(user_id, kind, source, target_id) DO NOTHING";
export const starterPlaybackEventPrefix = "starter-dialogue-playback:";

export function starterAttemptId(lessonId: string, version: number) {
  return `${lessonId}:${version}`;
}

export function appendLearnerAttempt(database: DatabaseSync, input: AttemptWrite) {
  const {
    userId, source, attemptId, occurredAt, responseMs, correct, reviewDue, evidence, sentence, starterLessonId, kana,
    contentVersion, audioVersions,
  } = input;
  const strength = evidence && "evidence" in evidence ? evidence.evidence : source === "starter" ? "weak" : null;
  database.prepare(`
    INSERT INTO learner_event_log
      (user_id, kind, source, target_id, occurred_at, correct, response_ms, review_due, strength,
       evidence_json, sentence_json, session_id, question_kind, lesson_id, stage, content_version, audio_versions_json)
    VALUES (?, 'attempt', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ${keepFirstWrite}
  `).run(userId, source, attemptId, occurredAt, Number(correct), responseMs, Number(Boolean(reviewDue)), strength,
    evidence ? JSON.stringify(evidence) : null, sentence ? JSON.stringify(sentence) : null,
    kana?.sessionId ?? null, kana?.questionKind ?? null, sentence?.lessonId ?? starterLessonId ?? null, sentence?.stage ?? null,
    contentVersion ?? null, audioVersions?.length ? JSON.stringify(audioVersions) : null);
}

export function appendStarterConceptEvent(database: DatabaseSync, user: string, key: string, occurredAt: string,
  event?: Extract<LearnerEvent, { kind: "concept_read" | "concept_reshown" }>) {
  // Concept checkpoints and reading events share the learner log. They are not graded practice attempts.
  database.prepare(`
    INSERT INTO learner_event_log (user_id, kind, source, target_id, occurred_at, evidence_json)
    VALUES (?, 'attempt', 'starter', ?, ?, ?)
    ${keepFirstWrite}
  `).run(user, key, occurredAt, event ? JSON.stringify(EventSchema.parse(event)) : null);
}

export function appendStarterEvidenceEvent(database: DatabaseSync, key: string, event: LearnerEvent, lessonId?: string) {
  database.prepare(`
    INSERT INTO learner_event_log (user_id, kind, source, target_id, occurred_at, strength, evidence_json, lesson_id)
    VALUES (?, 'attempt', 'starter', ?, ?, ?, ?, ?)
    ${keepFirstWrite}
  `).run(event.user, key, event.ts, "evidence" in event ? event.evidence : null,
    JSON.stringify(EventSchema.parse(event)), lessonId ?? null);
}

export function rememberKanaAudioDelivery(database: DatabaseSync, userId: string, questionId: string, version: string) {
  database.prepare(`
    INSERT INTO kana_audio_deliveries (user_id, question_id, version) VALUES (?, ?, ?)
    ON CONFLICT (user_id, question_id, version) DO NOTHING
  `).run(userId, questionId, version);
}

export function takeKanaAudioVersions(database: DatabaseSync, userId: string, questionId: string) {
  const rows = database.prepare(`
    SELECT version FROM kana_audio_deliveries WHERE user_id = ? AND question_id = ? ORDER BY rowid
  `).all(userId, questionId) as { version: string }[];
  database.prepare("DELETE FROM kana_audio_deliveries WHERE user_id = ? AND question_id = ?").run(userId, questionId);
  return rows.map(({ version }) => version);
}

function milestoneSource(kind: Milestone): AttemptSource {
  return kind === "exit_passed" ? "kana" : "starter";
}

export function appendLearnerMilestone(database: DatabaseSync, { userId, kind, targetId, occurredAt }: MilestoneWrite) {
  database.prepare(`
    INSERT INTO learner_event_log (user_id, kind, source, target_id, occurred_at)
    VALUES (?, ?, ?, ?, ?)
    ${keepFirstWrite}
  `).run(userId, kind, milestoneSource(kind), targetId, occurredAt);
}

export function readLearnerMilestoneTargets(database: DatabaseSync, userId: string, kind: Milestone) {
  const rows = database.prepare(`
    SELECT target_id FROM learner_event_log WHERE user_id = ? AND kind = ? AND source = ?
  `).all(userId, kind, milestoneSource(kind)) as { target_id: string }[];
  return new Set(rows.map(({ target_id }) => target_id));
}

export function readKanaExitTargets(database: DatabaseSync, userId: string, script: KanaScript) {
  const rows = database.prepare(`
    SELECT log.target_id FROM learner_event_log AS log
    LEFT JOIN learning_sessions AS session ON session.id = log.target_id AND session.user_id = log.user_id
    WHERE log.user_id = ? AND log.kind = 'exit_passed' AND log.source = 'kana'
      AND coalesce(session.kana_script, 'hiragana') = ?
  `).all(userId, script) as { target_id: string }[];
  return new Set(rows.map(({ target_id }) => target_id));
}

export function readKanaExitSummary(database: DatabaseSync, userId: string, sessionId: string) {
  const { total, correct, averageMs } = database.prepare(`
    SELECT count(*) AS total, coalesce(sum(correct), 0) AS correct, coalesce(avg(response_ms), 0) AS averageMs
    FROM learner_event_log
    WHERE user_id = ? AND source = 'kana' AND kind = 'attempt' AND session_id = ?
      AND question_kind = 'exit' AND correct IS NOT NULL
  `).get(userId, sessionId) as { total: number; correct: number; averageMs: number };
  return { total, correct, averageMs: Math.round(averageMs) };
}

function decodeEvent(row: EventRow): LearnerLogEvent {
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
    contentVersion: row.content_version,
    audioVersions: row.audio_versions_json ? JSON.parse(row.audio_versions_json) as string[] : [],
  };
}

export function readLearnerEvents(database: DatabaseSync, userId: string): LearnerLogEvent[] {
  const rows = database.prepare("SELECT * FROM learner_event_log WHERE user_id = ? ORDER BY seq").all(userId) as EventRow[];
  return rows.map(decodeEvent);
}

export function iterateLearnerEvents(database: DatabaseSync) {
  const rows = database.prepare("SELECT * FROM learner_event_log ORDER BY seq").iterate() as unknown as Iterable<EventRow>;
  return Iterator.from(rows).map(decodeEvent);
}

export function readLearnerEvidence(database: DatabaseSync, userId: string): LearnerEvent[] {
  const rows = database.prepare(`
    SELECT evidence_json FROM learner_event_log WHERE user_id = ? AND evidence_json IS NOT NULL ORDER BY seq
  `).all(userId) as { evidence_json: string }[];
  return rows.map(({ evidence_json }) => EventSchema.parse(JSON.parse(evidence_json)));
}

export function catchUpLearnerEvents(database: DatabaseSync) {
  const timestamp = "coalesce(answer.submitted_at, json_extract(answer.evidence_json, '$.ts'))";
  database.exec(`
    INSERT INTO learner_event_log
      (user_id, kind, source, target_id, occurred_at, day, correct, response_ms, review_due, strength,
       evidence_json, session_id, question_kind)
    SELECT answer.user_id, 'attempt', 'kana', answer.question_id, ${timestamp}, session.day,
      json_extract(answer.feedback_json, '$.correct'), answer.response_ms, answer.review_due,
      json_extract(answer.evidence_json, '$.evidence'), answer.evidence_json, session.id,
      CASE
        WHEN session.mode = 'exit' THEN 'exit'
        WHEN json_extract(answer.evidence_json, '$.dim') = '认读' THEN 'read'
        WHEN json_extract(answer.evidence_json, '$.dim') = '听辨' THEN 'listen'
        WHEN json_extract(answer.evidence_json, '$.kind') = 'concept_read' THEN 'contrast'
      END
    FROM learning_answers AS answer JOIN learning_sessions AS session
      ON session.id = answer.session_id AND session.user_id = answer.user_id
    WHERE answer.feedback_json IS NOT NULL OR answer.evidence_json IS NOT NULL
    ORDER BY answer.seq
    ${keepFirstWrite};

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

    INSERT INTO learner_event_log
      (user_id, kind, source, target_id, occurred_at, correct, response_ms, strength, lesson_id, stage)
    SELECT user_id, 'attempt', 'starter', lesson_id || ':' || version, submitted_at,
      correct, response_ms, 'weak', lesson_id, kind
    FROM starter_study_answers
    WHERE true
    ORDER BY rowid
    ${keepFirstWrite};

    -- The later completion action has no legacy timestamp.
    INSERT INTO learner_event_log (user_id, kind, source, target_id)
    SELECT user_id, 'starter_completed', 'starter', lesson_id
    FROM starter_study_progress
    WHERE stage = 'complete'
    ${keepFirstWrite};
  `);
}
