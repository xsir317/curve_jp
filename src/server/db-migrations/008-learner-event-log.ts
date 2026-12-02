import type { DatabaseSync } from "node:sqlite";

const columns = "user_id, kind, source, target_id, occurred_at, day, payload_json";

function legacyValues(row: "legacy" | "NEW") {
  const evidenceKind = `json_extract(${row}.evidence_json, '$.kind')`;
  return `
    ${row}.user_id,
    CASE
      WHEN ${row}.kind <> 'attempt' OR ${row}.correct IS NOT NULL THEN ${row}.kind
      WHEN ${evidenceKind} IN ('concept_read', 'concept_reshown', 'declare_mastered') THEN ${evidenceKind}
      WHEN ${row}.source = 'starter' AND ${row}.target_id LIKE 'concept:%' THEN 'concept_checkpoint'
      WHEN ${row}.source = 'starter' AND ${row}.target_id LIKE 'starter-dialogue-playback:%' THEN 'starter_dialogue_played'
      ELSE 'attempt'
    END,
    ${row}.source, ${row}.target_id, ${row}.occurred_at, ${row}.day,
    CASE
      WHEN ${row}.kind = 'exit_passed' THEN json_object('script', coalesce((
        SELECT session.kana_script FROM learning_sessions AS session
        WHERE session.user_id = ${row}.user_id AND session.id = ${row}.target_id
      ), 'hiragana'))
      WHEN ${row}.kind = 'starter_completed' THEN '{}'
      ELSE json_object(
        'correct', CASE ${row}.correct WHEN 0 THEN json('false') WHEN 1 THEN json('true') END,
        'responseMs', ${row}.response_ms,
        'reviewDue', json(iif(${row}.review_due = 1, 'true', 'false')),
        'strength', ${row}.strength,
        'evidence', json(${row}.evidence_json),
        'sentence', json(${row}.sentence_json),
        'sessionId', ${row}.session_id,
        'questionKind', ${row}.question_kind,
        'lessonId', ${row}.lesson_id,
        'stage', ${row}.stage,
        'contentVersion', ${row}.content_version,
        'audioVersions', json(coalesce(${row}.audio_versions_json, '[]'))
      )
    END
  `;
}

export function migrateLearnerEventLog(database: DatabaseSync) {
  database.exec(`
    CREATE TABLE learner_event_log_v2 (
      seq INTEGER PRIMARY KEY, user_id TEXT NOT NULL, kind TEXT NOT NULL, source TEXT NOT NULL,
      target_id TEXT NOT NULL, occurred_at TEXT, day TEXT,
      payload_json TEXT NOT NULL CHECK (json_valid(payload_json) AND json_type(payload_json) = 'object'),
      UNIQUE (user_id, kind, source, target_id)
    ) STRICT;
    CREATE INDEX learner_event_log_v2_user_seq ON learner_event_log_v2(user_id, seq);
    CREATE INDEX learner_event_log_v2_kana_session
      ON learner_event_log_v2(user_id, json_extract(payload_json, '$.sessionId'))
      WHERE source = 'kana' AND kind = 'attempt';
    INSERT INTO learner_event_log_v2 (seq, ${columns})
      SELECT legacy.seq, ${legacyValues("legacy")} FROM learner_event_log AS legacy ORDER BY legacy.seq;

    -- Older application images continue to append to the old table after a rollback.
    CREATE TRIGGER mirror_legacy_learner_event AFTER INSERT ON learner_event_log BEGIN
      INSERT INTO learner_event_log_v2 (${columns}) VALUES (${legacyValues("NEW")})
      ON CONFLICT (user_id, kind, source, target_id) DO NOTHING;
    END;
  `);
}
