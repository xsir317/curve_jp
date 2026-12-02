import { json, requireSession, route } from "../../../../../server/http.ts";
import { getRegularMaterialService } from "../../../../../server/regular-material.ts";
import { mp3Response } from "../../../../../web/mp3-response.ts";

export const runtime = "nodejs";
type Context = { params: Promise<{ lesson: string }> };

export const GET = route(async (request: Request, context: Context) => {
  const { userId, profile } = requireSession(request);
  const { lesson } = await context.params;
  const audio = profile ? getRegularMaterialService()?.audio(userId, lesson) : null;
  if (!audio) return json({ error: "未找到这段录音。" }, 404);
  return mp3Response(request, new Uint8Array(audio), "private, no-store");
});

export const HEAD = GET;
