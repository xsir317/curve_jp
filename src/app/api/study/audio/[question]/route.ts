import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { requireSession, RequestError, route } from "../../../../../server/http.ts";
import { getLearningCycle } from "../../../../../server/learning.ts";
import { mp3Response } from "../../../../../web/mp3-response.ts";

export const runtime = "nodejs";
type AudioContext = { params: Promise<{ question: string }> };

const sendAudio = route(async (request: Request, { params }: AudioContext) => {
  const { userId } = requireSession(request);
  const { question } = await params;
  const example = new URL(request.url).searchParams.get("example");
  if (example !== null && example !== "particle") throw new RequestError(404, "音频未找到。");
  const asset = getLearningCycle().audioFile(userId, question, example ?? undefined);
  const path = example === "particle" ? /^audio\/n5\/[a-z0-9._-]+\.mp3$/ : /^audio\/kana\/[a-z0-9._-]+\.mp3$/;
  if (!asset || !path.test(asset)) {
    throw new RequestError(404, "音频未找到。");
  }

  return mp3Response(request, new Uint8Array(readFileSync(resolve("content", asset))), "private, no-store");
});

export const GET = sendAudio;
export const HEAD = sendAudio;
