import type { DatabaseSync } from "node:sqlite";

export function migrateStudy(database: DatabaseSync) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS learning_sessions (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, day TEXT NOT NULL,
      mode TEXT NOT NULL CHECK (mode IN ('daily', 'exit')),
      steps_json TEXT NOT NULL, cursor INTEGER NOT NULL DEFAULT 0,
      step_count INTEGER NOT NULL, exit_passed INTEGER NOT NULL DEFAULT 0
    );
    DROP INDEX IF EXISTS learning_one_daily_session;
    CREATE INDEX IF NOT EXISTS learning_user_sessions ON learning_sessions(user_id, day);
    CREATE TABLE IF NOT EXISTS learning_answers (
      seq INTEGER PRIMARY KEY, user_id TEXT NOT NULL,
      session_id TEXT NOT NULL REFERENCES learning_sessions(id), question_id TEXT NOT NULL,
      evidence_json TEXT, feedback_json TEXT, response_ms INTEGER NOT NULL,
      review_due INTEGER NOT NULL DEFAULT 0, submitted_at TEXT, UNIQUE (user_id, question_id)
    );

    CREATE TABLE IF NOT EXISTS starter_study_progress (
      user_id TEXT NOT NULL,
      lesson_id TEXT NOT NULL,
      stage TEXT NOT NULL CHECK (stage IN (
        'listen', 'read', 'dictation', 'dictation-result', 'substitution', 'review-dialogue',
        'substitution-result', 'complete'
      )),
      version INTEGER NOT NULL,
      PRIMARY KEY (user_id, lesson_id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS starter_study_answers (
      user_id TEXT NOT NULL,
      lesson_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('dictation', 'substitution')),
      submitted_at TEXT NOT NULL,
      correct INTEGER NOT NULL CHECK (correct IN (0, 1)),
      response_ms INTEGER CHECK (response_ms BETWEEN 0 AND 86400000),
      PRIMARY KEY (user_id, lesson_id, version),
      FOREIGN KEY (user_id, lesson_id) REFERENCES starter_study_progress(user_id, lesson_id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS starter_answers_by_date ON starter_study_answers(user_id, submitted_at);

    CREATE TABLE IF NOT EXISTS content_issue_reports (
      id INTEGER PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES account_users(id) ON DELETE CASCADE,
      lesson_id TEXT NOT NULL,
      lesson_version INTEGER NOT NULL CHECK (lesson_version >= 0),
      step TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('audio', 'text', 'other')),
      target_ids_json TEXT NOT NULL,
      note TEXT NOT NULL CHECK (length(note) <= 200),
      reported_at TEXT NOT NULL,
      UNIQUE (user_id, lesson_id, lesson_version, kind)
    ) STRICT;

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
    CREATE INDEX IF NOT EXISTS learner_event_log_kana_session
      ON learner_event_log(user_id, session_id) WHERE kind = 'attempt' AND source = 'kana';
  `);

  const column = database.prepare("SELECT 1 FROM pragma_table_info(?) WHERE name = ?");
  if (!column.get("learning_answers", "submitted_at")) {
    database.exec("ALTER TABLE learning_answers ADD COLUMN submitted_at TEXT");
  }
  if (!column.get("starter_study_answers", "response_ms")) {
    database.exec("ALTER TABLE starter_study_answers ADD COLUMN response_ms INTEGER CHECK (response_ms BETWEEN 0 AND 86400000)");
  }
}
