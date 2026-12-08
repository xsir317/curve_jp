import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { LearnerProfileSchema, type LearnerProfile } from "../domain/learner.ts";
import { isSupplementalLevel, LearningStartingLevelSchema, type LearningStartingLevel } from "../domain/learning-start.ts";
import { FormalStudyLevelSchema, type FormalStudyLevel } from "../domain/formal-study.ts";

export type AccountProfile = Omit<LearnerProfile, "user"> & {
  minutes: number;
  showLearningActivity: boolean;
  includeAdvancedElectives?: true;
  supplementalLevels?: FormalStudyLevel[];
  startingLevel?: LearningStartingLevel;
};

const profileSchema = LearnerProfileSchema.extend({
  minutes: z.number().int().min(1).max(1440),
  showLearningActivity: z.boolean().optional(),
  includeAdvancedElectives: z.boolean().optional(),
  supplementalLevels: z.array(FormalStudyLevelSchema).max(4).optional(),
  startingLevel: LearningStartingLevelSchema.optional(),
  changeStartingLevel: LearningStartingLevelSchema.optional(),
}).refine(({ startingLevel, changeStartingLevel }) => !startingLevel || !changeStartingLevel);

const sessionLifetimeMs = 30 * 24 * 60 * 60 * 1000;
const passwordKeyLength = 64;
const dummySalt = "00000000000000000000000000000000";
const dummyKey = Buffer.alloc(passwordKeyLength);
const inviteAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

interface Credentials {
  username: string;
  password: string;
}

interface Registration extends Credentials {
  inviteCode: string;
}

export interface IssuedSession {
  userId: string;
  token: string;
  expiresAt: Date;
}

export interface AccountSession {
  userId: string;
  username: string;
  profile: AccountProfile | null;
  expiresAt: Date;
}

interface ProfileInput {
  goals: readonly string[];
  minutes: number;
  domains: readonly string[];
  showLearningActivity?: boolean;
  includeAdvancedElectives?: boolean;
  supplementalLevels?: FormalStudyLevel[];
  startingLevel?: LearningStartingLevel;
  changeStartingLevel?: LearningStartingLevel;
}

type LoginRow = { id: string; password_salt: string; password_hash: string };
type SessionRow = { user_id: string; username: string; expires_at: number; starting_level: LearningStartingLevel | null;
  include_advanced_electives: number | null; supplemental_levels: string | null } & (
  | { goals: null; minutes: null; domains: null; show_learning_activity: null }
  | { goals: string; minutes: number; domains: string; show_learning_activity: number }
);

export function includesAdvancedElectives(database: DatabaseSync, user: string) {
  return database.prepare("SELECT include_advanced_electives FROM account_profiles WHERE user_id = ?")
    .get(user)?.include_advanced_electives === 1;
}

type AccountErrorCode = "invalid_input" | "invalid_invite" | "username_taken" | "invalid_credentials";

export class AccountError extends Error {
  readonly code: AccountErrorCode;

  constructor(code: AccountErrorCode, message: string) {
    super(message);
    this.name = "AccountError";
    this.code = code;
  }
}

function normalizeUsername(username: string) {
  const displayName = username.trim().normalize("NFKC");
  if (!/^[\p{L}\p{N}_-]{2,32}$/u.test(displayName)) return null;
  return { displayName, key: displayName.toLowerCase().normalize("NFC") };
}

function normalizeInviteCode(code: string): string | null {
  const normalized = code.trim().toUpperCase();
  return /^[A-Z0-9_-]{8,128}$/.test(normalized) ? normalized : null;
}

function hashOpaqueSecret(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function passwordLengthIsValid(password: string): boolean {
  return password.length >= 8 && password.length <= 128;
}

function sessionTokenIsValid(token: string | null | undefined): token is string {
  return typeof token === "string" && /^[A-Za-z0-9_-]{43}$/.test(token);
}

export function readStartingLevel(database: DatabaseSync, user: string): LearningStartingLevel | undefined {
  const row = database.prepare("SELECT coalesce(formal_starting_level, starting_level) AS starting_level FROM account_profiles WHERE user_id = ?")
    .get(user) as { starting_level: LearningStartingLevel | null } | undefined;
  return row?.starting_level ?? undefined;
}

export function disabledSupplementalLevels(database: DatabaseSync, user: string): Set<FormalStudyLevel> {
  const row = database.prepare(`SELECT coalesce(formal_starting_level, starting_level) AS start, supplemental_levels
    FROM account_profiles WHERE user_id = ?`).get(user) as { start: LearningStartingLevel | null; supplemental_levels: string } | undefined;
  if (!row?.start) return new Set();
  const selected = JSON.parse(row.supplemental_levels) as FormalStudyLevel[];
  return new Set(FormalStudyLevelSchema.options.filter((level) => isSupplementalLevel(row.start ?? undefined, level) && !selected.includes(level)));
}

export class Accounts {
  private readonly db: DatabaseSync;
  private readonly clock: () => Date;

  constructor(database: DatabaseSync, clock: () => Date = () => new Date()) {
    this.db = database;
    this.clock = clock;
  }

  createInvite(code?: string): string {
    const normalizedCode = code === undefined ? undefined : normalizeInviteCode(code);
    if (normalizedCode === null) {
      throw new AccountError("invalid_input", "邀请码必须由 8 至 128 个字母、数字、短横线或下划线组成");
    }

    const insert = this.db.prepare(`
      INSERT INTO account_invites (code_hash) VALUES (?) ON CONFLICT(code_hash) DO NOTHING
    `);
    const attempts = normalizedCode === undefined ? 5 : 1;
    for (let attempt = 0; attempt < attempts; attempt++) {
      const candidate = normalizedCode ?? Array.from(randomBytes(8), (byte) => inviteAlphabet[byte & 31]).join("");
      if (insert.run(hashOpaqueSecret(candidate)).changes) return candidate;
    }
    throw new AccountError("invalid_invite", normalizedCode ? "该邀请码已存在" : "暂时无法生成唯一邀请码，请重试");
  }

  register({ username, password, inviteCode }: Registration): IssuedSession {
    const name = normalizeUsername(username);
    if (!name || !passwordLengthIsValid(password)) {
      throw new AccountError("invalid_input", "用户名须为 2 至 32 个字母、汉字、数字、短横线或下划线，密码须为 8 至 128 个字符");
    }

    const normalizedCode = normalizeInviteCode(inviteCode);
    if (!normalizedCode) throw new AccountError("invalid_invite", "邀请码无效或已被使用");

    const codeHash = hashOpaqueSecret(normalizedCode);
    const userId = randomUUID();
    const passwordSalt = randomBytes(16).toString("hex");
    const passwordHash = scryptSync(password, passwordSalt, passwordKeyLength).toString("hex");
    return this.inTransaction(() => {
      const invite = this.db.prepare(`
        SELECT 1 FROM account_invites WHERE code_hash = ? AND redeemed_by IS NULL
      `).get(codeHash);
      if (!invite) throw new AccountError("invalid_invite", "邀请码无效或已被使用");

      const user = this.db.prepare(`
        INSERT INTO account_users (id, username, username_key, password_salt, password_hash) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(username_key) DO NOTHING
      `).run(userId, name.displayName, name.key, passwordSalt, passwordHash);
      if (!user.changes) throw new AccountError("username_taken", "用户名已被使用");

      const redemption = this.db.prepare("UPDATE account_invites SET redeemed_by = ? WHERE code_hash = ?")
        .run(userId, codeHash);
      if (!redemption.changes) throw new AccountError("invalid_invite", "邀请码无效或已被使用");

      return this.issueSession(userId);
    });
  }

  login({ username, password }: Credentials): IssuedSession {
    const name = normalizeUsername(username);
    if (!name || !passwordLengthIsValid(password)) {
      throw new AccountError("invalid_credentials", "用户名或密码不正确");
    }

    const user = this.db.prepare("SELECT id, password_salt, password_hash FROM account_users WHERE username_key = ?")
      .get(name.key) as LoginRow | undefined;
    const expected = user ? Buffer.from(user.password_hash, "hex") : dummyKey;
    const actual = scryptSync(password, user?.password_salt ?? dummySalt, passwordKeyLength);
    if (!timingSafeEqual(expected, actual) || !user) {
      throw new AccountError("invalid_credentials", "用户名或密码不正确");
    }

    return this.inTransaction(() => {
      const now = this.clock().getTime();
      this.db.prepare("DELETE FROM account_sessions WHERE user_id = ? AND expires_at <= ?").run(user.id, now);
      return this.issueSession(user.id, now);
    });
  }

  getSession(token?: string | null): AccountSession | null {
    if (!sessionTokenIsValid(token)) return null;

    const row = this.db.prepare(`
      SELECT s.user_id, s.expires_at, u.username, p.goals, p.minutes, p.domains, p.show_learning_activity, p.include_advanced_electives, p.supplemental_levels,
        coalesce(p.formal_starting_level, p.starting_level) AS starting_level
      FROM account_sessions AS s
      JOIN account_users AS u ON u.id = s.user_id
      LEFT JOIN account_profiles AS p ON p.user_id = u.id
      WHERE s.token_hash = ? AND s.expires_at > ?
    `).get(hashOpaqueSecret(token), this.clock().getTime()) as SessionRow | undefined;
    if (!row) return null;

    const profile: AccountProfile | null = row.goals === null ? null : {
      goals: JSON.parse(row.goals),
      minutes: row.minutes,
      domains: JSON.parse(row.domains),
      showLearningActivity: row.show_learning_activity === 1,
      ...(row.include_advanced_electives === 1 && { includeAdvancedElectives: true }),
      ...(row.supplemental_levels && row.supplemental_levels !== "[]" && { supplementalLevels: JSON.parse(row.supplemental_levels) }),
      ...(row.starting_level && { startingLevel: row.starting_level }),
    };
    return { userId: row.user_id, username: row.username, expiresAt: new Date(row.expires_at), profile };
  }

  logout(token?: string | null): void {
    if (!sessionTokenIsValid(token)) return;
    this.db.prepare("DELETE FROM account_sessions WHERE token_hash = ?").run(hashOpaqueSecret(token));
  }

  saveProfile(userId: string, profile: ProfileInput): void {
    const parsed = profileSchema.safeParse({ ...profile, user: userId });
    if (!parsed.success) {
      throw new AccountError("invalid_input", "请检查学习目的、每日学习时间、兴趣领域和学习起点");
    }

    const { user, goals, minutes, domains, showLearningActivity, includeAdvancedElectives, startingLevel, changeStartingLevel, supplementalLevels } = parsed.data;
    const activity = showLearningActivity === undefined ? null : Number(showLearningActivity);
    const electives = includeAdvancedElectives === undefined ? null : Number(includeAdvancedElectives);
    const selected = changeStartingLevel ?? startingLevel;
    const legacyLevel = selected === "beginner" || selected === "N5" || selected === "N4" ? selected : null;
    const advancedLevel = selected && !legacyLevel ? selected : null;
    const change = Number(changeStartingLevel !== undefined);
    const supplements = supplementalLevels === undefined ? null : JSON.stringify([...new Set(supplementalLevels)]);
    this.db.prepare(`
      INSERT INTO account_profiles (user_id, goals, minutes, domains, show_learning_activity, starting_level, formal_starting_level,
        include_advanced_electives, supplemental_levels)
      VALUES (?, ?, ?, ?, COALESCE(?, 0), ?, ?, COALESCE(?, 0), COALESCE(?, '[]'))
      ON CONFLICT(user_id) DO UPDATE SET
        goals = excluded.goals,
        minutes = excluded.minutes,
        domains = excluded.domains,
        show_learning_activity = COALESCE(?, account_profiles.show_learning_activity),
        include_advanced_electives = COALESCE(?, account_profiles.include_advanced_electives),
        supplemental_levels = COALESCE(?, account_profiles.supplemental_levels),
        starting_level = CASE WHEN ? THEN excluded.starting_level WHEN account_profiles.formal_starting_level IS NULL
          THEN COALESCE(account_profiles.starting_level, excluded.starting_level) ELSE account_profiles.starting_level END,
        formal_starting_level = CASE WHEN ? THEN excluded.formal_starting_level WHEN account_profiles.starting_level IS NULL
          THEN COALESCE(account_profiles.formal_starting_level, excluded.formal_starting_level) ELSE account_profiles.formal_starting_level END
    `).run(user, JSON.stringify(goals), minutes, JSON.stringify(domains), activity, legacyLevel, advancedLevel, electives,
      supplements, activity, electives, supplements, change, change);
  }

  private inTransaction<T>(operation: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = operation();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  private issueSession(userId: string, now = this.clock().getTime()): IssuedSession {
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(now + sessionLifetimeMs);
    const session = this.db.prepare("INSERT INTO account_sessions (user_id, token_hash, expires_at) VALUES (?, ?, ?)")
      .run(userId, hashOpaqueSecret(token), expiresAt.getTime());
    if (!session.changes) throw new Error("无法写入登录会话。");
    return { userId, token, expiresAt };
  }
}
