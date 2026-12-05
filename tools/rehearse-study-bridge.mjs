import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chmodSync, constants, copyFileSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const actions = ["seed", "advance", "rollback", "verify"];
const [action, expectedVersion] = process.argv.slice(2);
assert.ok(actions.includes(action) && ["15", "16"].includes(expectedVersion), "指定验收步骤和预期数据库版本。");
assert.equal(process.env.CURVE_DB_PATH, "/scratch/curve.sqlite", "验收只可写独立暂存库。");
copyFileSync("/before.sqlite", process.env.CURVE_DB_PATH, constants.COPYFILE_EXCL);
chmodSync(process.env.CURVE_DB_PATH, 0o600);

const project = pathToFileURL(`${process.cwd()}/`);
const source = (name) => import(new URL(`src/server/${name}.ts`, project));
const [dbModule, accountModule, eventModule, kanaModule, starterModule, formalModule, storeModule] = await Promise.all([
  source("database"), source("accounts"), source("learner-events"), source("learning"), source("starter-study"),
  source("formal-study-services"), source("formal-study-store"),
]);
const database = dbModule.getDatabase();
const accounts = new accountModule.Accounts(database);
const kana = kanaModule.getLearningCycle();
const starter = starterModule.getStarterStudy();
const { n5, n4, n3 } = formalModule.getFormalStudyServices();
const formal = new Map([["N5", n5], ["N4", n4], ["N3", n3]]);
assert.ok(n5 && n4 && n3, "挂载实际 N5、N4、N3 教学包。");
assert.equal(database.prepare("PRAGMA user_version").get().user_version, Number(expectedVersion));

const minutes = 60;
const wrongText = (phase) => `けんしょう-${phase}-みかくにん`;
const eventsFor = (user) => eventModule.readLearnerEvents(database, user);

function register(label, startingLevel) {
  const learner = accounts.register({ username: `bridge-${label}-${randomUUID().slice(0, 8)}`,
    password: randomUUID(), inviteCode: accounts.createInvite() });
  accounts.saveProfile(learner.userId, { goals: ["jlpt"], domains: [], minutes, startingLevel });
  return learner.userId;
}

function kanaCheckpoint(user) {
  const row = database.prepare(`
    SELECT id, cursor, steps_json FROM learning_sessions WHERE user_id = ? AND kana_script = 'hiragana'
    ORDER BY rowid DESC LIMIT 1
  `).get(user);
  assert.ok(row, "假名会话已到达。");
  const step = JSON.parse(row.steps_json)[row.cursor];
  assert.ok(step, "保留活跃假名断点。");
  return { id: row.id, cursor: row.cursor, step };
}

function kanaGradedStep(user) {
  for (let index = 0; index < 20; index++) {
    const current = kanaCheckpoint(user);
    if (current.step.kind !== "learn") return current;
    kana.answer(user, minutes, current.step.id, "", 0);
  }
  throw new Error("假名课需能到达判分步骤。");
}

function starterCheckpoint(user) {
  const { lesson } = starter.view(user, kana.hasPassedExit(user));
  assert.ok(lesson, "保留活跃起步课。");
  return { lessonId: lesson.id, version: lesson.version, kind: lesson.step.kind };
}

function formalCheckpoint(level, user) {
  const state = formal.get(level).view(user);
  const snapshot = storeModule.readFormalStudySession(database, user, level);
  assert.ok(state.session && snapshot, `${level} 保留活跃课次。`);
  assert.equal(state.session.id, snapshot.id);
  return { id: snapshot.id, cursor: snapshot.cursor, stepId: state.session.step.id };
}

function formalQuestion(level, user) {
  const service = formal.get(level);
  for (let index = 0; index < 20; index++) {
    const state = service.view(user);
    assert.ok(state.session, `${level} 已开始课程`);
    const { id: sessionId, step } = state.session;
    if (step.question) return state.session;
    service.next(user, { sessionId, stepId: step.id });
  }
  throw new Error(`${level} 课程须能到达判分步骤。`);
}

function gradeFormal(level, user) {
  const service = formal.get(level);
  const { id: sessionId, step } = formalQuestion(level, user);
  const snapshot = storeModule.readFormalStudySession(database, user, level);
  const saved = JSON.parse(snapshot.plan).steps[snapshot.cursor];
  const answer = (level === "N5" ? saved.grading : saved.question).accepted[0];
  const attemptId = randomUUID();
  const command = { sessionId, stepId: step.id, questionId: step.question.id, answer, attemptId, elapsedMs: 620 };
  const graded = service.answer(user, command);
  assert.equal(graded.session?.step.feedback?.correct, true, `${level} 实际判分`);
  assert.deepEqual(service.answer(user, command), graded, `${level} 重交保留相同结果`);
  assert.equal(eventsFor(user).filter((event) => event.kind === "attempt" && event.attemptId.endsWith(attemptId)).length, 1);
  service.next(user, { sessionId, stepId: step.id });
  return formalCheckpoint(level, user);
}

function checkSnapshots(checkpoints) {
  const { users } = checkpoints;
  const { id, cursor } = kanaCheckpoint(users.kana);
  assert.deepEqual({ id, cursor }, checkpoints.kana, "假名跨镜像恢复原断点。");
  assert.deepEqual(starterCheckpoint(users.starter), checkpoints.starter, "起步课跨镜像恢复相同版本。");
  for (const level of formal.keys()) {
    assert.deepEqual(formalCheckpoint(level, users[level]), checkpoints.formal[level], `${level} 跨镜像恢复相同断点。`);
    assert.ok(storeModule.readFormalStudyEncounters(database, users[level], level).size > 0, `${level} 引入过知识点。`);
  }
  const firstWrong = eventsFor(users.kana).filter((event) => event.kind === "attempt" && event.attemptId === checkpoints.firstWrongId);
  assert.equal(firstWrong.length, 1);
  assert.deepEqual(firstWrong[0].submission, { kind: "typed", value: wrongText("seed") });
}

const snapshotState = (checkpoints) => {
  const { id, cursor } = kanaCheckpoint(checkpoints.users.kana);
  checkpoints.kana = { id, cursor };
  checkpoints.starter = starterCheckpoint(checkpoints.users.starter);
  checkpoints.formal = Object.fromEntries([...formal.keys()].map((level) => [level, formalCheckpoint(level, checkpoints.users[level])]));
};

let checkpoints;
if (action === "seed") {
  database.exec("CREATE TABLE curve_bridge_rehearsal (state TEXT NOT NULL CHECK (json_valid(state))) STRICT");
  const users = {
    kana: register("kana", "beginner"), starter: register("starter", "beginner"),
    N5: register("n5", "N5"), N4: register("n4", "N4"), N3: register("n3", "N3"),
  };

  kana.start(users.kana, minutes);
  const { step: firstQuestion } = kanaGradedStep(users.kana);
  assert.ok(!firstQuestion.options, "首道判分题须记录键入内容。");
  assert.equal(kana.answer(users.kana, minutes, firstQuestion.id, wrongText("seed"), 310).feedback?.correct, false);

  eventModule.appendLearnerMilestone(database, { userId: users.starter, kind: "exit_passed", targetId: randomUUID(),
    occurredAt: new Date().toISOString() });
  assert.ok(kana.hasPassedExit(users.starter), "已验收出口记录允许学习起步课。");
  starter.act(users.starter, true, { action: "start" });
  for (let index = 0; index < 5; index++) {
    const { lessonId, version, kind } = starterCheckpoint(users.starter);
    if (kind === "word" || kind === "dictation") break;
    starter.act(users.starter, true, { action: "advance", lessonId, version });
  }
  assert.ok(["word", "dictation"].includes(starterCheckpoint(users.starter).kind));

  n5.start(users.N5);
  for (const [level, service] of [["N4", n4], ["N3", n3]]) {
    const lesson = service.view(users[level]).modules.flatMap((module) => module.lessons).find(({ status }) => status === "ready");
    assert.ok(lesson, `${level} 有已审首课可开始。`);
    service.start(users[level], lesson.id);
  }
  for (const level of formal.keys()) formalQuestion(level, users[level]);
  checkpoints = { action, users, firstWrongId: firstQuestion.id };
} else {
  const row = database.prepare("SELECT state FROM curve_bridge_rehearsal").get();
  assert.ok(row, "验收必须从前一镜像生成的库继续。");
  checkpoints = JSON.parse(row.state);
  assert.equal(checkpoints.action, actions[actions.indexOf(action) - 1]);
  checkSnapshots(checkpoints);

  if (action !== "verify") {
    const { users } = checkpoints;
    const retried = kana.answer(users.kana, minutes, checkpoints.firstWrongId, wrongText(action), 199);
    assert.equal(retried.feedback?.correct, false, "回退时重交原题保留旧判分。");
    const { step } = kanaGradedStep(users.kana);
    assert.equal(kana.answer(users.kana, minutes, step.id, step.kana, 480).feedback?.correct, true, "实测假名判分。");

    const { lessonId, version, kind } = starterCheckpoint(users.starter);
    const result = starter.act(users.starter, true, { action: "answer", lessonId, version, answer: wrongText(action), responseMs: 510 });
    assert.equal(result.lesson.version, version + 1);
    assert.equal(result.lesson.step.kind, kind);
    assert.equal(result.lesson.step.incorrect, true, "实测起步课判分及版本推进。");
    for (const level of formal.keys()) gradeFormal(level, users[level]);
  } else {
    const { users } = checkpoints;
    assert.equal(eventsFor(users.kana).filter((event) => event.kind === "attempt" && event.correct).length, 2);
    assert.deepEqual(eventsFor(users.starter).filter((event) => event.kind === "attempt").map((event) => event.submission?.value),
      [wrongText("advance"), wrongText("rollback")]);
    for (const level of formal.keys()) {
      assert.equal(eventsFor(users[level]).filter((event) => event.kind === "attempt" && event.correct).length, 2);
    }
  }
  checkpoints.action = action;
  database.prepare("DELETE FROM curve_bridge_rehearsal").run();
}

snapshotState(checkpoints);
database.prepare("INSERT INTO curve_bridge_rehearsal (state) VALUES (?)").run(JSON.stringify(checkpoints));
checkSnapshots(checkpoints);
assert.equal(database.prepare("PRAGMA quick_check").get().quick_check, "ok");
assert.deepEqual(database.prepare("PRAGMA foreign_key_check").all(), []);
database.exec("PRAGMA wal_checkpoint(TRUNCATE)");
database.close();
console.error(`curve-bridge ${action} v${expectedVersion}: kana, starter, N5, N4, N3`);
process.stdout.write(readFileSync(process.env.CURVE_DB_PATH));
