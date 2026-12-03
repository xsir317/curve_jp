import { readFileSync } from "node:fs";
import { retainedContentAudioFile } from "../../../../../content/n5-mounted-content.ts";
import { checkAudioAccessRate } from "../../../../../server/access-limits.ts";
import { audioAssetId } from "../../../../../server/audio-asset.ts";
import { RequestError, route } from "../../../../../server/http.ts";
import { mp3Response } from "../../../../../web/mp3-response.ts";
import { starterReviewLearner } from "../../access.ts";

export const runtime = "nodejs";

type AudioContext = { params: Promise<{ question: string }> };

const sendAudio = route(async (request: Request, { params }: AudioContext) => {
  const { userId, review } = starterReviewLearner(request, "audio");
  const { question } = await params;
  const asset = review.audioFile(userId, question);
  const path = asset && /^audio\/(?:n5|n5review)\/[a-z0-9._-]+\.mp3$/u.test(asset) ? retainedContentAudioFile(asset) : null;
  if (!asset || !path) {
    throw new RequestError(404, "音频未找到。");
  }
  checkAudioAccessRate(userId, audioAssetId(asset), request.method);
  const bytes = new Uint8Array(readFileSync(path));
  return mp3Response(request, bytes, "private, no-store");
});

export const GET = sendAudio;
export const HEAD = sendAudio;
