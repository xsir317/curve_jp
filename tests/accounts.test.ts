import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { POST as saveProfile } from "../src/app/api/profile/route.ts";
import { AccountError, Accounts } from "../src/server/accounts.ts";
import { getDatabase, openDatabase } from "../src/server/database.ts";

const credentials = { username: "Learner", password: "correct horse battery" };
const profile = { goals: ["jlpt", "hobby"], minutes: 20, domains: ["料理"] };

function isError(code: AccountError["code"]) {
  return (error: unknown) => error instanceof AccountError && error.code === code;
}

test("邀请码只兑换一次，登录密码由服务端校验", (t) => {
  const database = openDatabase(":memory:");
  t.after(() => database.close());
  const accounts = new Accounts(database);
  const inviteCode = accounts.createInvite();

  assert.match(inviteCode, /^[A-HJ-NP-Z2-9]{8}$/u);
  assert.throws(() => accounts.register({ ...credentials, inviteCode: "invalid-code" }), isError("invalid_invite"));
  const registration = accounts.register({ ...credentials, inviteCode: inviteCode.toLowerCase() });
  const session = accounts.getSession(registration.token);
  assert.equal(session?.userId, registration.userId);
  assert.equal(session?.username, "Learner");
  assert.equal(session?.profile, null);
  assert.throws(() => accounts.register({ ...credentials, username: "其他人", inviteCode }), isError("invalid_invite"));
  assert.throws(() => accounts.login({ ...credentials, password: "incorrect password" }), isError("invalid_credentials"));
  assert.equal(accounts.login({ ...credentials, username: "  learner  " }).userId, registration.userId);
});

test("用户名冲突会回滚邀请码的兑换", (t) => {
  const database = openDatabase(":memory:");
  t.after(() => database.close());
  const accounts = new Accounts(database);
  const prior = accounts.register({ ...credentials, inviteCode: accounts.createInvite() });
  const inviteCode = accounts.createInvite("OLD_24_CHARACTER_INVITE1");

  assert.throws(() => accounts.register({ ...credentials, username: "LEARNER", inviteCode }), isError("username_taken"));
  const second = accounts.register({ ...credentials, username: "中文", inviteCode });
  assert.notEqual(prior.userId, second.userId);
});

test("会话未写入时注册失败，账号和邀请码兑换一并回滚", (t) => {
  const database = openDatabase(":memory:");
  t.after(() => database.close());
  const accounts = new Accounts(database);
  const inviteCode = accounts.createInvite();
  database.exec(`
    CREATE TRIGGER ignore_session_insert BEFORE INSERT ON account_sessions
    BEGIN
      SELECT RAISE(IGNORE);
    END;
  `);

  assert.throws(() => accounts.register({ ...credentials, inviteCode }));
  assert.equal(database.prepare("SELECT count(*) AS total FROM account_users").get()?.total, 0);
  assert.equal(database.prepare("SELECT redeemed_by FROM account_invites").get()?.redeemed_by, null);

  database.exec("DROP TRIGGER ignore_session_insert");
  const registration = accounts.register({ ...credentials, inviteCode });
  assert.equal(accounts.getSession(registration.token)?.userId, registration.userId);
});

test("会话独立且可注销，到期的令牌不能使用", (t) => {
  const database = openDatabase(":memory:");
  t.after(() => database.close());
  let now = new Date("2026-11-30T00:00:00.000Z");
  const accounts = new Accounts(database, () => now);
  const first = accounts.register({ ...credentials, inviteCode: accounts.createInvite() });
  const second = accounts.login(credentials);

  assert.notEqual(first.token, second.token);
  assert.equal(accounts.getSession(), null);
  assert.equal(accounts.getSession("not-a-valid-token"), null);
  accounts.logout(first.token);
  accounts.logout(first.token);
  assert.equal(accounts.getSession(first.token), null);
  assert.equal(accounts.getSession(second.token)?.userId, first.userId);
  now = second.expiresAt;
  assert.equal(accounts.getSession(second.token), null);
});

test("登录成功只清理本人过期会话，失败时保留所有会话", (t) => {
  const database = openDatabase(":memory:");
  t.after(() => database.close());
  let now = new Date("2026-11-30T00:00:00.000Z");
  const accounts = new Accounts(database, () => now);
  const expired = accounts.register({ ...credentials, inviteCode: accounts.createInvite() });
  const other = accounts.register({ ...credentials, username: "Other", inviteCode: accounts.createInvite() });
  now = new Date("2026-12-01T00:00:00.000Z");
  const active = accounts.login(credentials);
  now = expired.expiresAt;

  const sessions = database.prepare("SELECT user_id, expires_at FROM account_sessions ORDER BY expires_at, user_id");
  const before = sessions.all();
  assert.throws(() => accounts.login({ ...credentials, password: "incorrect password" }), isError("invalid_credentials"));
  assert.deepEqual(sessions.all(), before);
  database.exec(`
    CREATE TRIGGER ignore_login_session_insert BEFORE INSERT ON account_sessions
    BEGIN
      SELECT RAISE(IGNORE);
    END;
  `);
  assert.throws(() => accounts.login(credentials));
  assert.deepEqual(sessions.all(), before);
  database.exec("DROP TRIGGER ignore_login_session_insert");

  const latest = accounts.login(credentials);
  assert.deepEqual(sessions.all().map((row) => ({ ...row })), [
    { user_id: other.userId, expires_at: other.expiresAt.getTime() },
    { user_id: active.userId, expires_at: active.expiresAt.getTime() },
    { user_id: latest.userId, expires_at: latest.expiresAt.getTime() },
  ]);
  assert.equal(accounts.getSession(active.token)?.userId, active.userId);
  assert.equal(accounts.getSession(latest.token)?.userId, latest.userId);
});

test("学习资料兼容旧客户端并保留已确认的学习起点", async (t) => {
  process.env.CURVE_DB_PATH = ":memory:";
  const database = getDatabase();
  t.after(() => database.close());
  const accounts = new Accounts(database);
  const registration = accounts.register({ ...credentials, inviteCode: accounts.createInvite() });
  const other = accounts.register({ ...credentials, username: "Other", inviteCode: accounts.createInvite() });
  const save = (token: string, fields: object) => saveProfile(new Request("http://curve.test/api/profile", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: `curve_session=${token}` },
    body: JSON.stringify(fields),
  }));

  const initial = await save(registration.token, profile);
  assert.equal(initial.status, 200);
  assert.equal((await initial.json()).account.profile.showLearningActivity, false);
  assert.equal((await save(other.token, profile)).status, 200);

  assert.equal((await save(registration.token, { ...profile, showLearningActivity: true })).status, 200);
  const legacy = await save(registration.token, { ...profile, minutes: 30 });
  assert.equal(legacy.status, 200);
  assert.deepEqual((await legacy.json()).account.profile, {
    ...profile, minutes: 30, showLearningActivity: true,
  });
  assert.equal(accounts.getSession(other.token)?.profile?.showLearningActivity, false);

  assert.equal((await save(registration.token, { ...profile, showLearningActivity: "false" })).status, 400);
  assert.equal(accounts.getSession(registration.token)?.profile?.showLearningActivity, true);
  assert.equal((await save(registration.token, { ...profile, showLearningActivity: false })).status, 200);
  assert.equal(accounts.getSession(registration.token)?.profile?.showLearningActivity, false);

  const selected = await save(registration.token, { ...profile, startingLevel: "N4" });
  assert.equal(selected.status, 200);
  assert.equal((await selected.json()).account.profile.startingLevel, "N4");
  const retry = await save(registration.token, { ...profile, startingLevel: "N4" });
  assert.equal(retry.status, 200);
  const legacyEdit = await save(registration.token, { ...profile, minutes: 40 });
  assert.equal(legacyEdit.status, 200);
  assert.equal((await legacyEdit.json()).account.profile.startingLevel, "N4");
  const conflictingEdit = await save(registration.token, { ...profile, minutes: 45, startingLevel: "N5" });
  assert.equal(conflictingEdit.status, 200);
  assert.equal((await conflictingEdit.json()).account.profile.startingLevel, "N4");
  assert.equal(accounts.getSession(registration.token)?.profile?.minutes, 45);
  assert.equal(accounts.getSession(other.token)?.profile?.startingLevel, undefined);
  const advanced = await save(other.token, { ...profile, startingLevel: "N3" });
  assert.equal(advanced.status, 200);
  const advancedProfile = (await advanced.json()).account.profile;
  assert.equal(advancedProfile.startingLevel, "N4");
  assert.equal(advancedProfile.formalStartingLevel, "N3");
  assert.equal(accounts.getSession(other.token)?.profile?.startingLevel, "N3");
  assert.equal((await save(other.token, { ...profile, startingLevel: "N2" })).status, 400);

  const adjusting = accounts.register({ ...credentials, username: "Adjusting", inviteCode: accounts.createInvite() });
  accounts.saveProfile(adjusting.userId, { ...profile, startingLevel: "N4" });
  const changed = await save(adjusting.token, { ...profile, changeStartingLevel: "N3" });
  assert.equal(changed.status, 200);
  assert.deepEqual((await changed.json()).account.profile, {
    ...profile, showLearningActivity: false, startingLevel: "N4", formalStartingLevel: "N3",
  });
  const oldClient = await save(adjusting.token, { ...profile, startingLevel: "N4" });
  assert.equal((await oldClient.json()).account.profile.formalStartingLevel, "N3");
  assert.equal((await save(adjusting.token, { ...profile, changeStartingLevel: "N1" })).status, 400);
  assert.equal((await save(adjusting.token, { ...profile, startingLevel: "N4", changeStartingLevel: "N5" })).status, 400);
  assert.equal(accounts.getSession(adjusting.token)?.profile?.startingLevel, "N3");

  const lowered = await save(adjusting.token, { ...profile, changeStartingLevel: "N5" });
  assert.equal(lowered.status, 200);
  assert.deepEqual((await lowered.json()).account.profile, { ...profile, showLearningActivity: false, startingLevel: "N5" });
  assert.equal(accounts.getSession(other.token)?.profile?.startingLevel, "N3");
});

test("新账号可以在首次保存学习资料时确认 N5 起点", (t) => {
  const database = openDatabase(":memory:");
  t.after(() => database.close());
  const accounts = new Accounts(database);
  const registration = accounts.register({ ...credentials, inviteCode: accounts.createInvite() });
  accounts.saveProfile(registration.userId, { ...profile, startingLevel: "N5" });
  assert.equal(accounts.getSession(registration.token)?.profile?.startingLevel, "N5");
});

test("引导资料及会话重开后保留，数据库不存密码或令牌明文", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "curve-account-test-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const filename = join(directory, "nested", "curve.sqlite");

  let token: string;
  let inviteCode: string;
  const database = openDatabase(filename);
  try {
    const accounts = new Accounts(database);
    inviteCode = accounts.createInvite();
    const registration = accounts.register({ ...credentials, inviteCode });
    token = registration.token;
    assert.throws(() => accounts.saveProfile(registration.userId, { ...profile, minutes: 0 }), isError("invalid_input"));
    assert.throws(() => accounts.saveProfile(registration.userId, { ...profile, goals: ["hobby", "hobby"] }), isError("invalid_input"));
    assert.equal(accounts.getSession(token)?.profile, null);
    accounts.saveProfile(registration.userId, profile);
  } finally {
    database.close();
  }

  const reopened = openDatabase(filename);
  try {
    const accounts = new Accounts(reopened);
    assert.deepEqual(accounts.getSession(token)?.profile, { ...profile, showLearningActivity: false });
    const rows = ["account_users", "account_invites", "account_sessions"]
      .map((table) => reopened.prepare(`SELECT * FROM ${table}`).all());
    const stored = JSON.stringify(rows);
    assert.equal(stored.includes(credentials.password), false);
    assert.equal(stored.includes(token), false);
    assert.equal(stored.includes(inviteCode), false);
  } finally {
    reopened.close();
  }
});
