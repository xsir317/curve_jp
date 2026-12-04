import { isIP } from "node:net";
import { z } from "zod";
import { accessLimits, isRateLimitError } from "./access-limits.ts";
import type { Account } from "../domain/study.ts";
import { AccountError, Accounts, type AccountSession } from "./accounts.ts";
import { getDatabase } from "./database.ts";
import { StudyError } from "./learning.ts";

const COOKIE = "curve_session";

export class RequestError extends Error {
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
  readonly status: number;
}

export function accounts() {
  return new Accounts(getDatabase());
}

export function sessionToken(request: Request) {
  return request.headers.get("cookie")?.split(";").map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
}

export function sessionCookie(token: string, expires: Date) {
  const secure = process.env.CURVE_SECURE_COOKIES === "1" ? "; Secure" : "";
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Expires=${expires.toUTCString()}${secure}`;
}

export function publicAccount(session: AccountSession | null): Account | null {
  if (!session) return null;
  const { username, profile } = session;
  const level = profile?.startingLevel;
  if (profile && (level === "N3" || level === "N2" || level === "N1")) {
    return { username, profile: { ...profile, startingLevel: "N4", formalStartingLevel: level } };
  }
  return { username, profile };
}

export function sessionView(request: Request) {
  return { account: publicAccount(accounts().getSession(sessionToken(request))) };
}

export function requireSession(request: Request, kind: "api" | "audio" = "api") {
  const session = accounts().getSession(sessionToken(request));
  if (!session) throw new RequestError(401, "请先登录。");
  if (kind === "audio") accessLimits.checkAudioRequest(session.userId);
  else accessLimits.checkApi(session.userId);
  return session;
}

export async function requestJson(request: Request): Promise<unknown> {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host") ?? new URL(request.url).host;
  if (origin && URL.parse(origin)?.host !== host) throw new RequestError(403, "请从学习页面提交。");
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new RequestError(415, "请使用 JSON 提交。");
  }
  const reader = request.body?.getReader();
  if (!reader) throw new RequestError(400, "提交内容为空。");
  const decoder = new TextDecoder();
  let size = 0;
  let body = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 16_000) {
      await reader.cancel();
      throw new RequestError(413, "提交内容过长。");
    }
    body += decoder.decode(value, { stream: true });
  }
  body += decoder.decode();
  try {
    return JSON.parse(body);
  } catch {
    throw new RequestError(400, "提交内容无效。");
  }
}

export function json(data: unknown, status = 200, cookie?: string) {
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (cookie) headers.set("Set-Cookie", cookie);
  return Response.json(data, { status, headers });
}

export function route<T extends unknown[]>(handler: (...args: T) => Response | Promise<Response>) {
  return async (...args: T) => {
    const request = args[0];
    try {
      if (request instanceof Request && process.env.NODE_ENV === "production") {
        // Curve's loopback-only upstream receives this header from Caddy.
        const source = request.headers.get("x-curve-client");
        if (source && isIP(source)) accessLimits.checkSource(source);
      }
      return await handler(...args);
    } catch (error) {
      if (isRateLimitError(error)) {
        const response = request instanceof Request && request.method === "HEAD"
          ? new Response(null, { status: 429, headers: { "Cache-Control": "no-store" } })
          : json({ error: error.message }, 429);
        response.headers.set("Retry-After", String(error.retryAfter));
        return response;
      }
      if (error instanceof RequestError) return json({ error: error.message }, error.status);
      if (error instanceof StudyError) return json({ error: error.message }, 409);
      if (error instanceof AccountError) {
        const status = error.code === "invalid_credentials" ? 401 : error.code === "username_taken" ? 409 : 400;
        return json({ error: error.message }, status);
      }
      if (error instanceof z.ZodError) return json({ error: "请检查填写的内容。" }, 400);
      console.error(error);
      return json({ error: "暂时无法完成，请稍后重试。" }, 500);
    }
  };
}
