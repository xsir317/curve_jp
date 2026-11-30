import { z } from "zod";
import { accounts, json, requestJson, route, sessionCookie, sessionToken, sessionView } from "../../../server/http.ts";

export const runtime = "nodejs";
const credentials = { username: z.string().max(128), password: z.string().max(128) };
const AccountRequest = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("register"), ...credentials, inviteCode: z.string().max(128) }),
  z.strictObject({ action: z.literal("login"), ...credentials }),
  z.strictObject({ action: z.literal("logout") }),
]);

export const GET = route((request: Request) => json(sessionView(request)));

export const POST = route(async (request: Request) => {
  const input = AccountRequest.parse(await requestJson(request));
  const service = accounts();
  if (input.action === "logout") {
    service.logout(sessionToken(request));
    return json({ account: null }, 200, sessionCookie("", new Date(0)));
  }
  const issued = input.action === "register" ? service.register(input) : service.login(input);
  const session = service.getSession(issued.token);
  if (!session) throw new Error("无法读取新建会话");
  return json({ account: { username: session.username, profile: session.profile } },
    input.action === "register" ? 201 : 200, sessionCookie(issued.token, issued.expiresAt));
});
