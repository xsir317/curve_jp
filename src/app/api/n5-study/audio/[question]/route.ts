import { readFile } from "node:fs/promises";
import { retainedContentAudioFile } from "../../../../../content/n5-mounted-content.ts";
import { checkAudioAccessRate } from "../../../../../server/access-limits.ts";
import { audioAssetId } from "../../../../../server/audio-asset.ts";
import { RequestError, route } from "../../../../../server/http.ts";
import { getN5StudyService } from "../../../../../server/n5-study.ts";
import { mp3Response } from "../../../../../web/mp3-response.ts";
import { n5StudyLearner } from "../../access.ts";

export const runtime = "nodejs";

type AudioContext = { params: Promise<{ question: string }> };

const sendAudio = route(async (request: Request, { params }: AudioContext) => {
  const userId = n5StudyLearner(request, "audio");
  const { question } = await params;
  const asset = getN5StudyService()?.questionAudioReference(userId, question);
  const path = asset && retainedContentAudioFile(asset);
  if (!asset || !path) throw new RequestError(404, "音频未找到。");
  checkAudioAccessRate(userId, audioAssetId(asset), request.method);
  try {
    return mp3Response(request, new Uint8Array(await readFile(path)), "private, no-store");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new RequestError(404, "音频未找到。");
    throw error;
  }
});

export const GET = sendAudio;
export const HEAD = sendAudio;
