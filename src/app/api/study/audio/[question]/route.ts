import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { checkAudioAccessRate } from "../../../../../server/access-limits.ts";
import { audioAssetId } from "../../../../../server/audio-asset.ts";
import { requireSession, RequestError, route } from "../../../../../server/http.ts";
import { getLearningCycle } from "../../../../../server/learning.ts";
import { mp3Response } from "../../../../../web/mp3-response.ts";

export const runtime = "nodejs";
type AudioContext = { params: Promise<{ question: string }> };

const sendAudio = route(async (request: Request, { params }: AudioContext) => {
  const { userId } = requireSession(request, "audio");
  const { question } = await params;
  const paramsFromUrl = new URL(request.url).searchParams;
  const example = paramsFromUrl.get("example");
  const script = paramsFromUrl.get("script");
  if (example !== null && example !== "particle") throw new RequestError(404, "音频未找到。");
  if (script !== null && (script !== "katakana" || example !== null)) throw new RequestError(404, "音频未找到。");
  const cycle = getLearningCycle(script ?? "hiragana");
  const asset = cycle.audioFile(userId, question, example ?? undefined);
  const path = example === "particle" ? /^audio\/n5\/[a-z0-9._-]+\.mp3$/ : /^audio\/kana\/[a-z0-9._-]+\.mp3$/;
  if (!asset || !path.test(asset)) {
    throw new RequestError(404, "音频未找到。");
  }

  checkAudioAccessRate(userId, audioAssetId(asset), request.method);
  const body = new Uint8Array(readFileSync(resolve("content", asset)));
  const response = mp3Response(request, body, "private, no-store");
  if (request.method === "GET" && response.ok && !example) cycle.recordAudioDelivery(userId, question, body);
  return response;
});

export const GET = sendAudio;
export const HEAD = sendAudio;
