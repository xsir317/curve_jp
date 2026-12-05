import type { DatabaseSync } from "node:sqlite";
import { catchUpLearnerEvents } from "../learner-events.ts";
import { catchUpRegularReadingEvents } from "../regular-material-events.ts";

const obsoleteSessions = ["n5_study_sessions", "n4_study_sessions", "n3_study_sessions"];
const obsoleteMilestones = ["n4_study_exposures", "n4_study_lessons", "n3_study_exposures", "n3_study_lessons"];
const legacyEventTable = "learner_event_log";

export function retireStudyBridge(database: DatabaseSync) {
  // Import old snapshots once while the previous migration's synchronization still applies.
  catchUpLearnerEvents(database);
  catchUpRegularReadingEvents(database);

  database.exec("DROP TRIGGER mirror_legacy_learner_event");
  for (const table of obsoleteSessions) {
    for (const action of ["insert", "update", "delete"]) {
      database.exec(`DROP TRIGGER ${table}_sync_${action}`);
    }
  }
  for (const table of obsoleteMilestones) {
    database.exec(`DROP TRIGGER ${table}_sync_insert`);
  }

  // Retain the data with names that an unsupported image cannot continue to write.
  for (const table of [legacyEventTable, ...obsoleteSessions, ...obsoleteMilestones]) {
    database.exec(`ALTER TABLE ${table} RENAME TO retired_${table}`);
  }
}
