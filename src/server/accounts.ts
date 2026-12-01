import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { and, eq, gt } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-sqlite";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { z } from "zod";
import { LearnerProfileSchema, type LearnerProfile } from "../domain/learner.ts";

const users = sqliteTable("account_users", {
  id: text("id").primaryKey(),
  username: text("username").notNull(),
  usernameKey: text("username_key").notNull().unique(),
  passwordSalt: text("password_salt").notNull(),
  passwordHash: text("password_hash").notNull(),
});

const invites = sqliteTable("account_invites", {
  codeHash: text("code_hash").primaryKey(),
  redeemedBy: text("redeemed_by").references(() => users.id),
});

const sessions = sqliteTable("account_sessions", {
  tokenHash: text("token_hash").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id),
  expiresAt: integer("expires_at").notNull(),
});

export type AccountProfile = Omit<LearnerProfile, "user"> & { minutes: number; showLearningActivity: boolean };

const profiles = sqliteTable("account_profiles", {
  userId: text("user_id").primaryKey().references(() => users.id),
  goals: text("goals", { mode: "json" }).$type<AccountProfile["goals"]>().notNull(),
  minutes: integer("minutes").notNull(),
  domains: text("domains", { mode: "json" }).$type<AccountProfile["domains"]>().notNull(),
  showLearningActivity: integer("show_learning_activity", { mode: "boolean" }).notNull().default(false),
});

const profileSchema = LearnerProfileSchema.extend({
  minutes: z.number().int().min(1).max(1440),
  showLearningActivity: z.boolean().optional(),
});

const sessionLifetimeMs = 30 * 24 * 60 * 60 * 1000;
const passwordKeyLength = 64;
const dummySalt = "00000000000000000000000000000000";
const dummyKey = Buffer.alloc(passwordKeyLength);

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

export class Accounts {
  private readonly db: ReturnType<typeof drizzle>;
  private readonly clock: () => Date;

  constructor(database: DatabaseSync, clock: () => Date = () => new Date()) {
    this.db = drizzle({ client: database });
    this.clock = clock;
  }

  createInvite(code = randomBytes(18).toString("base64url")): string {
    const normalizedCode = normalizeInviteCode(code);
    if (!normalizedCode) {
      throw new AccountError("invalid_input", "邀请码必须由 8 至 128 个字母、数字、短横线或下划线组成");
    }

    const codeHash = hashOpaqueSecret(normalizedCode);
    const created = this.db.insert(invites).values({ codeHash }).onConflictDoNothing().returning().get();
    if (!created) throw new AccountError("invalid_invite", "该邀请码已存在");
    return normalizedCode;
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
    return this.db.transaction((transaction) => {
      const invite = transaction.select().from(invites).where(eq(invites.codeHash, codeHash)).get();
      if (!invite || invite.redeemedBy) throw new AccountError("invalid_invite", "邀请码无效或已被使用");

      const user = transaction.insert(users).values({
        id: userId,
        username: name.displayName,
        usernameKey: name.key,
        passwordSalt,
        passwordHash,
      }).onConflictDoNothing({ target: users.usernameKey }).returning({ id: users.id }).get();
      if (!user) throw new AccountError("username_taken", "用户名已被使用");

      transaction.update(invites).set({ redeemedBy: userId }).where(eq(invites.codeHash, codeHash)).run();
      return this.issueSession(userId, transaction);
    }, { behavior: "immediate" });
  }

  login({ username, password }: Credentials): IssuedSession {
    const name = normalizeUsername(username);
    if (!name || !passwordLengthIsValid(password)) {
      throw new AccountError("invalid_credentials", "用户名或密码不正确");
    }

    const user = this.db.select().from(users).where(eq(users.usernameKey, name.key)).get();
    const expected = user ? Buffer.from(user.passwordHash, "hex") : dummyKey;
    const actual = scryptSync(password, user?.passwordSalt ?? dummySalt, passwordKeyLength);
    if (!timingSafeEqual(expected, actual) || !user) {
      throw new AccountError("invalid_credentials", "用户名或密码不正确");
    }

    return this.issueSession(user.id);
  }

  getSession(token?: string | null): AccountSession | null {
    if (!sessionTokenIsValid(token)) return null;

    const row = this.db.select({
      userId: sessions.userId,
      expiresAt: sessions.expiresAt,
      username: users.username,
      profile: {
        goals: profiles.goals,
        minutes: profiles.minutes,
        domains: profiles.domains,
        showLearningActivity: profiles.showLearningActivity,
      },
    }).from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .leftJoin(profiles, eq(profiles.userId, users.id))
      .where(and(eq(sessions.tokenHash, hashOpaqueSecret(token)), gt(sessions.expiresAt, this.clock().getTime())))
      .get();
    if (!row) return null;

    return { ...row, expiresAt: new Date(row.expiresAt) };
  }

  logout(token?: string | null): void {
    if (!sessionTokenIsValid(token)) return;
    this.db.delete(sessions).where(eq(sessions.tokenHash, hashOpaqueSecret(token))).run();
  }

  saveProfile(userId: string, profile: ProfileInput): void {
    const parsed = profileSchema.safeParse({ ...profile, user: userId });
    if (!parsed.success) {
      throw new AccountError("invalid_input", "请检查学习目的、每日学习时间和兴趣领域");
    }

    const { user, ...settings } = parsed.data;
    this.db.insert(profiles).values({ userId: user, ...settings })
      .onConflictDoUpdate({ target: profiles.userId, set: settings })
      .run();
  }

  private issueSession(userId: string, database: Pick<ReturnType<typeof drizzle>, "insert"> = this.db): IssuedSession {
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(this.clock().getTime() + sessionLifetimeMs);
    database.insert(sessions).values({
      userId,
      tokenHash: hashOpaqueSecret(token),
      expiresAt: expiresAt.getTime(),
    }).run();
    return { userId, token, expiresAt };
  }
}
