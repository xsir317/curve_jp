import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { FormalStudyLevel } from "../domain/formal-study.ts";
import { EventSchema, type LearnerEvent } from "../domain/learner.ts";
import { isUsableMasteryEvidence } from "./formal-mastery-evidence.ts";
import type { KanaScript } from "./kana-study.ts";
import { legacyStudyBridgeEnabled } from "./legacy-study-bridge.ts";
import { replayDeclarations } from "./starter-mastery.ts";

type AttemptSource = "kana" | "starter";
type Milestone = "exit_passed" | "starter_completed";
type StarterStage = "dictation" | "substitution";
type EvidenceStrength = "strong" | "weak";
type KanaQuestionKind = "read" | "listen" | "contrast" | "word" | "exit";
type Submission = { kind: "typed" | "choice"; value: string };
type FormalStudySource = `${Lowercase<FormalStudyLevel>}-study`;
export type FormalStudyMilestone = "study_card_encountered" | "study_lesson_completed";
type FormalStudyMilestonePayload = {
  level: FormalStudyLevel;
  contentVersion?: string;
  sessionId?: string;
  lessonId?: string;
};
export type FormalStudyMilestoneWrite = FormalStudyMilestonePayload & {
  userId: string;
  targetId: string;
  occurredAt: string;
  day?: string;
};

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
  source: string;
  occurredAt: string | null;
  day: string | null;
};

type AttemptPayload = {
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
  submission?: Submission;
  level?: FormalStudyLevel;
  questionId?: string;
};

export type LearnerAttemptEvent = EventPosition & AttemptPayload & { kind: "attempt"; attemptId: string };
export type LearnerMilestoneEvent = EventPosition & { targetId: string } & (
  { kind: "exit_passed"; script: KanaScript } | { kind: "starter_completed" }
);
type FormalStudyMilestoneEvent = EventPosition & FormalStudyMilestonePayload & { kind: FormalStudyMilestone; targetId: string };
type LearnerSupplementEvent = EventPosition & { targetId: string } & (
  { kind: "concept_read" | "concept_reshown"; evidence: LearnerEvent } |
  { kind: "declare_mastered"; evidence: LearnerEvent; level?: FormalStudyLevel; contentVersion?: string } |
  { kind: "concept_checkpoint" } |
  { kind: "starter_dialogue_played"; lessonId: string; contentVersion: string }
);
type RegularActivity = { materialId: string } & (
  { kind: "reading_answered"; questionIndex: number; optionId: string; correct: boolean } |
  { kind: "reading_completed" } |
  { kind: "reading_exposed"; itemId: string; incidental?: boolean; legacy?: boolean } |
  { kind: "reading_introduced"; itemId: string } |
  { kind: "production_hinted" | "production_revised"; itemId: string; correct: boolean; wrongText?: string } |
  { kind: "reading_followup"; itemId: string; answered: boolean } |
  { kind: "fixed_listening_played"; recordingVersion: string }
);
const weakRegularKinds = ["reading_answered", "reading_exposed", "production_hinted", "production_revised", "reading_followup"] as const;
type WeakRegularKind = typeof weakRegularKinds[number];
type RegularLearnerEvent = EventPosition & { targetId: string } & (
  Extract<RegularActivity, { kind: WeakRegularKind }> & { strength: "weak" } |
  Extract<RegularActivity, { kind: "reading_completed" | "reading_introduced" | "fixed_listening_played" }>
);
export type LearnerLogEvent = LearnerAttemptEvent | LearnerMilestoneEvent | FormalStudyMilestoneEvent | LearnerSupplementEvent | RegularLearnerEvent;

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
  submission?: Submission;
};

type MilestoneWrite = { userId: string; kind: Milestone; targetId: string; occurredAt: string };

type EventRow = {
  seq: number;
  user_id: string;
  kind: string;
  source: string;
  target_id: string;
  occurred_at: string | null;
  day: string | null;
  payload_json: string;
};

const keepFirstWrite = "ON CONFLICT(user_id, kind, source, target_id) DO NOTHING";

const ungradedAttempt: AttemptPayload = {
  correct: null, responseMs: null, reviewDue: false, strength: null, evidence: null,
  sentence: null, sessionId: null, questionKind: null, lessonId: null, stage: null, contentVersion: null, audioVersions: [],
};

type LegacyCompatibleEvent = {
  userId: string;
  kind: "attempt" | Milestone | LearnerSupplementEvent["kind"];
  source: AttemptSource;
  targetId: string;
  occurredAt: string;
  payload: Partial<AttemptPayload> & { script?: KanaScript };
};

function appendLegacyCompatibleEvent(database: DatabaseSync, { userId, kind, source, targetId, occurredAt,
  payload }: LegacyCompatibleEvent) {
  const insert = () => database.prepare(`
    INSERT INTO learner_event_log_v2 (user_id, kind, source, target_id, occurred_at, payload_json)
    VALUES (?, ?, ?, ?, ?, ?)
    ${keepFirstWrite}
  `).run(userId, kind, source, targetId, occurredAt, JSON.stringify(payload)).changes !== 0;

  if (!legacyStudyBridgeEnabled(database)) return insert();
  database.exec("SAVEPOINT append_learner_event");
  try {
    const inserted = insert();
    if (inserted) {
      // The prior image deduplicates against the old row before touching the common ledger.
      const legacyKind = kind === "exit_passed" || kind === "starter_completed" ? kind : "attempt";
      const { correct = null, responseMs = null, reviewDue = false, strength = null, evidence = null, sentence = null,
        sessionId = null, questionKind = null, lessonId = null, stage = null, contentVersion = null, audioVersions = [] } = payload;
      database.prepare(`
        INSERT INTO learner_event_log
          (user_id, kind, source, target_id, occurred_at, correct, response_ms, review_due, strength,
           evidence_json, sentence_json, session_id, question_kind, lesson_id, stage, content_version, audio_versions_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ${keepFirstWrite}
      `).run(userId, legacyKind, source, targetId, occurredAt, correct === null ? null : Number(correct), responseMs,
        Number(reviewDue), strength, evidence ? JSON.stringify(evidence) : null, sentence ? JSON.stringify(sentence) : null,
        sessionId, questionKind, lessonId, stage, contentVersion, audioVersions.length ? JSON.stringify(audioVersions) : null);
    }
    database.exec("RELEASE append_learner_event");
    return inserted;
  } catch (error) {
    database.exec("ROLLBACK TO append_learner_event; RELEASE append_learner_event");
    throw error;
  }
}

export function starterAttemptId(lessonId: string, version: number) {
  return `${lessonId}:${version}`;
}

export function appendLearnerAttempt(database: DatabaseSync, input: AttemptWrite) {
  const {
    userId, source, attemptId, occurredAt, responseMs, correct, reviewDue, evidence, sentence, starterLessonId, kana,
    contentVersion, audioVersions, submission,
  } = input;
  const strength = evidence && "evidence" in evidence ? evidence.evidence : source === "starter" ? "weak" : null;
  return appendLegacyCompatibleEvent(database, { userId, source, kind: "attempt", targetId: attemptId, occurredAt,
    payload: { correct, responseMs, reviewDue: Boolean(reviewDue), strength, evidence: evidence ?? null, sentence: sentence ?? null,
      sessionId: kana?.sessionId ?? null, questionKind: kana?.questionKind ?? null,
      lessonId: sentence?.lessonId ?? starterLessonId ?? null, stage: sentence?.stage ?? null,
      contentVersion: contentVersion ?? null, audioVersions: audioVersions ?? [],
      ...(submission && (submission.kind === "choice" || !correct) && { submission }) } });
}

type StudyAttemptWrite = {
  userId: string; attemptId: string; day: string; sessionId: string;
  evidence: Extract<LearnerEvent, { outcome: string }>; reviewDue: boolean; submission: Submission;
  contentVersion?: string; lessonId?: string; audioVersions?: string[]; questionId?: string;
};

export function formalStudySource(level: FormalStudyLevel): FormalStudySource {
  return `${level.toLowerCase() as Lowercase<FormalStudyLevel>}-study`;
}

function formalLevelFromSource(source: string): FormalStudyLevel | undefined {
  return /^n[1-5]-study$/u.test(source) ? source.slice(0, 2).toUpperCase() as FormalStudyLevel : undefined;
}

export function appendStudyAttempt(database: DatabaseSync, source: FormalStudySource, {
  userId, attemptId, day, sessionId, evidence, reviewDue, submission, contentVersion, lessonId, audioVersions = [], questionId,
}: StudyAttemptWrite) {
  const correct = evidence.outcome === "pass";
  const payload: AttemptPayload = {
    correct, responseMs: evidence.response_ms ?? null, reviewDue, strength: evidence.evidence,
    evidence: EventSchema.parse(evidence), sentence: null, sessionId, questionKind: null,
    lessonId: lessonId ?? null, stage: null, contentVersion: contentVersion ?? null, audioVersions,
    ...(submission.kind === "choice" || !correct ? { submission } : {}),
    level: formalLevelFromSource(source), questionId,
  };
  return database.prepare(`
    INSERT INTO learner_event_log_v2 (user_id, kind, source, target_id, occurred_at, day, payload_json)
    VALUES (?, 'attempt', ?, ?, ?, ?, ?)
    ${keepFirstWrite}
  `).run(userId, source, attemptId, evidence.ts, day, JSON.stringify(payload)).changes !== 0;
}

export function appendN5StudyAttempt(database: DatabaseSync, input: StudyAttemptWrite) {
  return appendStudyAttempt(database, "n5-study", input);
}

export function appendFormalStudyMilestone(database: DatabaseSync, kind: FormalStudyMilestone, {
  userId, targetId, occurredAt, day, ...payload
}: FormalStudyMilestoneWrite) {
  return database.prepare(`
    INSERT INTO learner_event_log_v2 (user_id, kind, source, target_id, occurred_at, day, payload_json)
    VALUES (?, ?, ?, ?, ?, coalesce(?, date(?, '+8 hours')), ?)
    ${keepFirstWrite}
  `).run(userId, kind, formalStudySource(payload.level), targetId, occurredAt, day ?? null, occurredAt,
    JSON.stringify(payload)).changes !== 0;
}

export function appendFormalStudyDeclaration(database: DatabaseSync, { userId, item, level, occurredAt, day, contentVersion }:
  Omit<FormalStudyMilestoneWrite, "targetId" | "lessonId" | "sessionId"> & { item: string }) {
  if (replayDeclarations(readLearnerEvidence(database, userId, item), userId, new Date(occurredAt)).has(item)) return false;
  const declarationId = randomUUID();
  // Keep the persisted evidence readable by the previous release. The source identifies the formal owner.
  const evidence = EventSchema.parse({ user: userId, ts: occurredAt, kind: "declare_mastered", item, declaration_id: declarationId });
  return database.prepare(`
    INSERT INTO learner_event_log_v2 (user_id, kind, source, target_id, occurred_at, day, payload_json)
    VALUES (?, 'declare_mastered', ?, ?, ?, coalesce(?, date(?, '+8 hours')), ?)
    ${keepFirstWrite}
  `).run(userId, formalStudySource(level), `mastery:${declarationId}`, occurredAt, day ?? null, occurredAt,
    JSON.stringify({ level, contentVersion, evidence })).changes !== 0;
}

export function appendStarterConceptEvent(database: DatabaseSync, user: string, key: string, occurredAt: string,
  event?: Extract<LearnerEvent, { kind: "concept_read" | "concept_reshown" }>) {
  // Concept checkpoints and reading events share the learner log. They are not graded practice attempts.
  appendLegacyCompatibleEvent(database, { userId: user, kind: event?.kind ?? "concept_checkpoint", source: "starter",
    targetId: key, occurredAt, payload: event ? { evidence: EventSchema.parse(event) } : {} });
}

export function appendStarterEvidenceEvent(database: DatabaseSync, key: string, event: LearnerEvent, lessonId?: string) {
  const kind = "kind" in event ? event.kind : "attempt";
  const evidence = EventSchema.parse(event);
  const payload = kind === "attempt"
    ? { ...ungradedAttempt, evidence, strength: "evidence" in event ? event.evidence : null, lessonId: lessonId ?? null }
    : { evidence, lessonId: lessonId ?? null };
  appendLegacyCompatibleEvent(database, { userId: event.user, kind, source: "starter", targetId: key,
    occurredAt: event.ts, payload });
}

export function appendStarterDialoguePlayback(database: DatabaseSync, userId: string, lessonId: string,
  contentVersion: string, occurredAt: string) {
  appendLegacyCompatibleEvent(database, { userId, kind: "starter_dialogue_played", source: "starter",
    targetId: `starter-dialogue-playback:${contentVersion}`, occurredAt, payload: { lessonId, contentVersion } });
}

export function appendRegularLearnerEvent(database: DatabaseSync,
  input: Omit<EventPosition, "seq" | "source" | "day"> & { targetId: string; day?: string } & RegularActivity) {
  const { userId, targetId, occurredAt, day, kind, ...activity } = input;
  const payload = weakRegularKinds.some((value) => value === kind) ? { ...activity, strength: "weak" } : activity;
  database.prepare(`
    INSERT INTO learner_event_log_v2 (user_id, kind, source, target_id, occurred_at, day, payload_json)
    VALUES (?, ?, 'regular', ?, ?, ?, ?)
    ${keepFirstWrite}
  `).run(userId, kind, targetId, occurredAt, day ?? null, JSON.stringify(payload));
}

export function readRegularCoveredItems(database: DatabaseSync, userId: string) {
  const rows = database.prepare(`
    SELECT json_extract(payload_json, '$.itemId') AS item FROM learner_event_log_v2
    WHERE user_id = ? AND source = 'regular' AND (
      kind = 'reading_introduced' OR (kind = 'reading_exposed'
        AND json_extract(payload_json, '$.legacy') = 1
        AND coalesce(json_extract(payload_json, '$.incidental'), 0) = 0)
    )
  `).all(userId) as { item: string }[];
  return new Set(rows.map(({ item }) => item));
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
  const session = kind === "exit_passed" ? database.prepare("SELECT kana_script FROM learning_sessions WHERE user_id = ? AND id = ?")
    .get(userId, targetId) as { kana_script: KanaScript } | undefined : undefined;
  const payload = kind === "exit_passed" ? { script: session?.kana_script ?? "hiragana" as const } : {};
  appendLegacyCompatibleEvent(database, { userId, kind, source: milestoneSource(kind), targetId, occurredAt, payload });
}

export function readLearnerMilestoneTargets(database: DatabaseSync, userId: string, kind: Milestone) {
  const rows = database.prepare(`
    SELECT target_id FROM learner_event_log_v2 WHERE user_id = ? AND kind = ? AND source = ?
  `).all(userId, kind, milestoneSource(kind)) as { target_id: string }[];
  return new Set(rows.map(({ target_id }) => target_id));
}

export function readKanaExitTargets(database: DatabaseSync, userId: string, script: KanaScript) {
  const rows = database.prepare(`
    SELECT target_id FROM learner_event_log_v2
    WHERE user_id = ? AND kind = 'exit_passed' AND source = 'kana'
      AND json_extract(payload_json, '$.script') = ?
  `).all(userId, script) as { target_id: string }[];
  return new Set(rows.map(({ target_id }) => target_id));
}

export function readKanaExitSummary(database: DatabaseSync, userId: string, sessionId: string) {
  const { total, correct, averageMs } = database.prepare(`
    SELECT count(*) AS total, coalesce(sum(json_extract(payload_json, '$.correct')), 0) AS correct,
      coalesce(avg(json_extract(payload_json, '$.responseMs')), 0) AS averageMs
    FROM learner_event_log_v2
    WHERE user_id = ? AND source = 'kana' AND kind = 'attempt'
      AND json_extract(payload_json, '$.sessionId') = ?
      AND json_extract(payload_json, '$.questionKind') = 'exit'
      AND json_extract(payload_json, '$.correct') IS NOT NULL
  `).get(userId, sessionId) as { total: number; correct: number; averageMs: number };
  return { total, correct, averageMs: Math.round(averageMs) };
}

function decodeEvidence(value: unknown, source: string): LearnerEvent {
  const event = EventSchema.parse(value);
  return "kind" in event && event.kind === "declare_mastered" && formalLevelFromSource(source)
    ? { ...event, owner: "formal" } : event;
}

function decodeEvent(row: EventRow): LearnerLogEvent | null {
  const position = {
    seq: row.seq, userId: row.user_id, source: row.source, occurredAt: row.occurred_at, day: row.day,
  };
  const { kind, target_id: targetId } = row;
  const payload = JSON.parse(row.payload_json);
  switch (kind) {
    case "attempt": {
      const attempt = payload as AttemptPayload;
      return { ...position, kind, attemptId: targetId, ...attempt,
        evidence: attempt.evidence ? EventSchema.parse(attempt.evidence) : null };
    }
    case "concept_read":
    case "concept_reshown":
      return { ...position, kind, targetId, evidence: EventSchema.parse(payload.evidence) };
    case "declare_mastered":
      return { ...position, kind, targetId, evidence: decodeEvidence(payload.evidence, row.source),
        ...(payload.level && { level: payload.level }), ...(payload.contentVersion && { contentVersion: payload.contentVersion }) };
    case "concept_checkpoint":
    case "starter_completed":
      return { ...position, kind, targetId };
    case "study_card_encountered":
    case "study_lesson_completed":
      return { ...position, kind, targetId, ...payload };
    case "starter_dialogue_played":
      return { ...position, kind, targetId, lessonId: payload.lessonId, contentVersion: payload.contentVersion };
    case "exit_passed":
      return { ...position, kind, targetId, script: payload.script };
    case "reading_answered":
    case "reading_completed":
    case "reading_exposed":
    case "reading_introduced":
    case "production_hinted":
    case "production_revised":
    case "reading_followup":
    case "fixed_listening_played":
      return { ...payload, ...position, kind, targetId };
    default:
      return null;
  }
}

export function readLearnerEvents(database: DatabaseSync, userId: string): LearnerLogEvent[] {
  const rows = database.prepare("SELECT * FROM learner_event_log_v2 WHERE user_id = ? ORDER BY seq").all(userId) as EventRow[];
  return rows.map(decodeEvent).filter((event) => event !== null);
}

export function iterateLearnerEvents(database: DatabaseSync) {
  const rows = database.prepare("SELECT * FROM learner_event_log_v2 ORDER BY seq").iterate() as unknown as Iterable<EventRow>;
  return Iterator.from(rows).map(decodeEvent).filter((event) => event !== null);
}

export function readLearnerEvidence(database: DatabaseSync, userId: string, item?: string): LearnerEvent[] {
  const rows = database.prepare(`
    SELECT source, CASE WHEN source = 'n3-study' THEN json_extract(payload_json, '$.contentVersion') END AS contentVersion,
      CASE WHEN source = 'n3-study' THEN json_extract(payload_json, '$.questionId') END AS questionId,
      json_extract(payload_json, '$.evidence') AS evidence FROM learner_event_log_v2
    WHERE user_id = ? AND kind IN ('attempt', 'concept_read', 'concept_reshown', 'declare_mastered')
      AND json_extract(payload_json, '$.evidence') IS NOT NULL
      ${item === undefined ? "" : "AND json_extract(payload_json, '$.evidence.item') = ?"}
    ORDER BY seq
  `).all(userId, ...(item === undefined ? [] : [item])) as {
    evidence: string; source: string; contentVersion: string | null; questionId: string | null;
  }[];
  return rows.flatMap((row) => {
    const event = decodeEvidence(JSON.parse(row.evidence), row.source);
    return isUsableMasteryEvidence(event, row) ? [event] : [];
  });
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
