import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { RequestError, route } from "../../../../../server/http.ts";
import { mp3Response } from "../../../../../web/mp3-response.ts";
import { starterReviewLearner } from "../../access.ts";

export const runtime = "nodejs";

type AudioContext = { params: Promise<{ question: string }> };

const sendAudio = route(async (request: Request, { params }: AudioContext) => {
  const { userId, review } = starterReviewLearner(request);
  const { question } = await params;
  const asset = review.audioFile(userId, question);
  if (!asset || !/^audio\/n5\/[a-z0-9._-]+\.mp3$/u.test(asset)) {
    throw new RequestError(404, "音频未找到。");
  }
  const bytes = new Uint8Array(readFileSync(resolve("content", asset)));
  return mp3Response(request, bytes, "private, no-store");
});

export const GET = sendAudio;
export const HEAD = sendAudio;
