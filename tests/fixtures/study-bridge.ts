import { DatabaseSync } from "node:sqlite";
import { migrateAccounts } from "../../src/server/db-migrations/001-accounts.ts";
import { migrateStudy } from "../../src/server/db-migrations/002-study.ts";
import { migrateStudyVersions } from "../../src/server/db-migrations/003-study-versions.ts";
import { migrateStarterWordCheckpoints } from "../../src/server/db-migrations/004-starter-word-checkpoints.ts";
import { migrateStarterReviewSessions } from "../../src/server/db-migrations/005-starter-review-sessions.ts";
import { migrateKanaScript } from "../../src/server/db-migrations/006-kana-script.ts";
import { migrateRegularMaterials } from "../../src/server/db-migrations/007-regular-materials.ts";
import { migrateLearnerEventLog } from "../../src/server/db-migrations/008-learner-event-log.ts";
import { migrateRegularPractice } from "../../src/server/db-migrations/009-regular-practice.ts";
import { migrateN5StudySessions } from "../../src/server/db-migrations/010-n5-study-sessions.ts";
import { migrateN4Study } from "../../src/server/db-migrations/011-n4-study.ts";
import { migrateLearningStart } from "../../src/server/db-migrations/012-learning-start.ts";
import { migrateFormalStudyQuota } from "../../src/server/db-migrations/013-formal-study-quota.ts";
import { migrateN3Study } from "../../src/server/db-migrations/014-n3-study.ts";
import { migrateFormalStudy } from "../../src/server/db-migrations/015-formal-study.ts";
import { retireStudyBridge } from "../../src/server/db-migrations/016-retire-study-bridge.ts";
import { catchUpLearnerEvents } from "../../src/server/learner-events.ts";
import { catchUpRegularReadingEvents } from "../../src/server/regular-material-events.ts";

const bridgeMigrations = [migrateAccounts, migrateStudy, migrateStudyVersions, migrateStarterWordCheckpoints,
  migrateStarterReviewSessions, migrateKanaScript, migrateRegularMaterials, migrateLearnerEventLog, migrateRegularPractice,
  migrateN5StudySessions, migrateN4Study, migrateLearningStart, migrateFormalStudyQuota, migrateN3Study, migrateFormalStudy];

export function openDatabaseWithStudyBridge(filename: string) {
  const database = new DatabaseSync(filename);
  try {
    database.exec("PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; BEGIN IMMEDIATE;");
    const version = Number(database.prepare("PRAGMA user_version").get()?.user_version);
    if (version > bridgeMigrations.length) throw new Error("旧学习兼容桥验收只能打开退役前的数据库。");
    for (let index = version; index < bridgeMigrations.length; index++) {
      bridgeMigrations[index](database);
      database.exec(`PRAGMA user_version = ${index + 1}`);
    }
    catchUpLearnerEvents(database);
    catchUpRegularReadingEvents(database);
    database.exec("COMMIT");
    return database;
  } catch (error) {
    database.close();
    throw error;
  }
}

export function createV16StudyDatabase(filename: string) {
  const database = openDatabaseWithStudyBridge(filename);
  try {
    database.exec("BEGIN IMMEDIATE;");
    retireStudyBridge(database);
    database.exec("PRAGMA user_version = 16; COMMIT;");
    return database;
  } catch (error) {
    database.close();
    throw error;
  }
}
