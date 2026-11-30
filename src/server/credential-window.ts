import { isIP } from "node:net";

const minute = 60_000;

export class CredentialWindow {
  readonly #perSource: number;
  readonly #total: number;
  readonly #attempts = new Map<string, number>();
  #requests = 0;
  #resetAt = Number.NEGATIVE_INFINITY;

  constructor(perSource: number, total: number) {
    this.#perSource = perSource;
    this.#total = total;
  }

  take(source: string, now = Date.now()) {
    if (now >= this.#resetAt) {
      this.#requests = 0;
      this.#attempts.clear();
      this.#resetAt = now + minute;
    }
    const key = isIP(source) ? source : "direct";
    const attempts = this.#attempts.get(key) ?? 0;
    if (attempts >= this.#perSource || this.#requests >= this.#total) {
      return Math.ceil((this.#resetAt - now) / 1000);
    }
    this.#attempts.set(key, attempts + 1);
    this.#requests += 1;
    return 0;
  }
}
