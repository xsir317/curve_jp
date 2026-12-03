import { isIP } from "node:net";
import { z } from "zod";
import { CredentialWindow } from "../../../../server/credential-window.ts";
import { accounts, json, requestJson, route, sessionCookie, sessionToken, sessionView } from "../../../../server/http.ts";

export const runtime = "nodejs";
const credentialsWindow = new CredentialWindow(20, 60);
const credentials = { username: z.string().max(128), password: z.string().max(128) };
const AccountRequest = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("register"), ...credentials, inviteCode: z.string().max(128) }),
  z.strictObject({ action: z.literal("login"), ...credentials }),
  z.strictObject({ action: z.literal("logout") }),
]);

export const GET = route((request: Request) => json(sessionView(request)));

export const POST = route(async (request: Request) => {
  const input = AccountRequest.parse(await requestJson(request));
  if (input.action === "logout") {
    accounts().logout(sessionToken(request));
    return json({ account: null }, 200, sessionCookie("", new Date(0)));
  }
  if (process.env.NODE_ENV === "production") {
    // The loopback-only upstream receives this address from Curve's Caddy proxy.
    const source = request.headers.get("x-curve-client");
    if (source === null || !isIP(source)) {
      console.warn({ event: "curve.auth.client_source_unavailable", reason: source === null ? "missing" : "invalid" });
      return json({ error: "暂时无法完成，请稍后重试。" }, 503);
    }
    const retryIn = credentialsWindow.take(source);
    if (retryIn > 0) {
      return Response.json({ error: "请求过多，请稍后再试。" }, {
        status: 429, headers: { "Cache-Control": "no-store", "Retry-After": String(retryIn) },
      });
    }
  }
  const service = accounts();
  const issued = input.action === "register" ? service.register(input) : service.login(input);
  const session = service.getSession(issued.token);
  if (!session) throw new Error("无法读取新建会话");
  return json({ account: { username: session.username, profile: session.profile } },
    input.action === "register" ? 201 : 200, sessionCookie(issued.token, issued.expiresAt));
});
