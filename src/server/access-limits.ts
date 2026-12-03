const windowMs = 60_000;
const maxDistinctAudio = 24;
const message = "请求过于频繁，请稍后再试。";
const rateLimit = Symbol.for("curve.rateLimitError");

export class RateLimitError extends Error {
  readonly [rateLimit] = true;
  readonly retryAfter: number;

  constructor(message: string, retryAfter: number) {
    super(message);
    this.retryAfter = retryAfter;
  }
}

export function isRateLimitError(error: unknown): error is RateLimitError {
  return error instanceof Error && rateLimit in error;
}

type Budget = { tokens: number; updatedAt: number };

export class AccessLimits {
  readonly #clock: () => number;
  readonly #budgets = new Map<string, Budget>();
  readonly #audioAssets = new Map<string, Map<string, number>>();
  #nextCleanup = 0;

  constructor(clock: () => number = () => performance.now()) {
    this.#clock = clock;
  }

  #removeExpired(now: number) {
    if (now < this.#nextCleanup) return;
    this.#nextCleanup = now + windowMs;
    for (const [key, budget] of this.#budgets) {
      if (budget.updatedAt <= now - windowMs) this.#budgets.delete(key);
    }
    for (const [user, assets] of this.#audioAssets) {
      this.#expireAssets(assets, now);
      if (!assets.size) this.#audioAssets.delete(user);
    }
  }

  #take(key: string, burst: number, perSecond: number) {
    const now = this.#clock();
    this.#removeExpired(now);
    const budget = this.#budgets.get(key);
    const tokens = budget ? Math.min(burst, budget.tokens + (now - budget.updatedAt) * perSecond / 1000) : burst;
    if (tokens < 1) throw new RateLimitError(message, Math.ceil((1 - tokens) / perSecond));
    this.#budgets.set(key, { tokens: tokens - 1, updatedAt: now });
  }

  #expireAssets(assets: Map<string, number>, now: number) {
    for (const [asset, requestedAt] of assets) {
      if (requestedAt > now - windowMs) break;
      assets.delete(asset);
    }
  }

  checkSource(source: string) {
    this.#take(`source:${source}`, 120, 20);
  }

  checkApi(user: string) {
    this.#take(`api:${user}`, 12, 1);
  }

  checkAudioRequest(user: string) {
    this.#take(`audio:${user}`, 48, 3);
  }

  checkAudioAsset(user: string, asset: string, method: string) {
    if (method === "HEAD") return;
    const now = this.#clock();
    this.#removeExpired(now);
    const assets = this.#audioAssets.get(user) ?? new Map<string, number>();
    this.#expireAssets(assets, now);
    if (assets.has(asset)) return;
    const oldest = assets.values().next().value;
    if (assets.size >= maxDistinctAudio && oldest !== undefined) {
      throw new RateLimitError("短时间内读取了过多录音，请稍后再试。", Math.ceil((oldest + windowMs - now) / 1000));
    }
    assets.set(asset, now);
    this.#audioAssets.set(user, assets);
  }
}

// Next.js can bundle the same module separately for different route handlers.
const shared = globalThis as typeof globalThis & { curveAccessLimits?: AccessLimits };
export const accessLimits = shared.curveAccessLimits ??= new AccessLimits();

export function checkAudioAccessRate(user: string, asset: string, method: string) {
  accessLimits.checkAudioAsset(user, asset, method);
}
