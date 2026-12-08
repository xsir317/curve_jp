import type { DatabaseSync } from "node:sqlite";
import { migrateAccounts } from "./db-migrations/001-accounts.ts";
import { migrateStudy } from "./db-migrations/002-study.ts";
import { migrateStudyVersions } from "./db-migrations/003-study-versions.ts";
import { migrateStarterWordCheckpoints } from "./db-migrations/004-starter-word-checkpoints.ts";
import { migrateStarterReviewSessions } from "./db-migrations/005-starter-review-sessions.ts";
import { migrateKanaScript } from "./db-migrations/006-kana-script.ts";
import { migrateRegularMaterials } from "./db-migrations/007-regular-materials.ts";
import { migrateLearnerEventLog } from "./db-migrations/008-learner-event-log.ts";
import { migrateRegularPractice } from "./db-migrations/009-regular-practice.ts";
import { migrateN5StudySessions } from "./db-migrations/010-n5-study-sessions.ts";
import { migrateN4Study } from "./db-migrations/011-n4-study.ts";
import { migrateLearningStart } from "./db-migrations/012-learning-start.ts";
import { migrateFormalStudyQuota } from "./db-migrations/013-formal-study-quota.ts";
import { migrateN3Study } from "./db-migrations/014-n3-study.ts";
import { migrateFormalStudy } from "./db-migrations/015-formal-study.ts";
import { retireStudyBridge } from "./db-migrations/016-retire-study-bridge.ts";
import { migrateFormalContentIssues } from "./db-migrations/017-formal-content-issues.ts";
import { migrateAdvancedElectives } from "./db-migrations/018-advanced-electives.ts";
import { migrateContentIssueContext } from "./db-migrations/019-content-issue-context.ts";
import { migrateSupplementalStudy } from "./db-migrations/020-supplemental-study.ts";

const migrations = [migrateAccounts, migrateStudy, migrateStudyVersions, migrateStarterWordCheckpoints, migrateStarterReviewSessions,
  migrateKanaScript, migrateRegularMaterials, migrateLearnerEventLog, migrateRegularPractice, migrateN5StudySessions, migrateN4Study,
  migrateLearningStart, migrateFormalStudyQuota, migrateN3Study, migrateFormalStudy, retireStudyBridge, migrateFormalContentIssues,
  migrateAdvancedElectives, migrateContentIssueContext, migrateSupplementalStudy];

export function migrateDatabase(database: DatabaseSync) {
  const row = database.prepare("PRAGMA user_version").get();
  for (let index = Number(row?.user_version); index < migrations.length; index++) {
    migrations[index](database);
    database.exec(`PRAGMA user_version = ${index + 1}`);
  }
}
