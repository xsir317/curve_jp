import { readFile } from "node:fs/promises";
import { RequestError, route } from "../../../../../server/http.ts";
import { getN5StudyService } from "../../../../../server/n5-study.ts";
import { mp3Response } from "../../../../../web/mp3-response.ts";
import { n5StudyLearner } from "../../access.ts";

export const runtime = "nodejs";

type AudioContext = { params: Promise<{ question: string }> };

const sendAudio = route(async (request: Request, { params }: AudioContext) => {
  const userId = n5StudyLearner(request);
  const { question } = await params;
  const path = getN5StudyService()?.audioFile(userId, question);
  if (!path) throw new RequestError(404, "音频未找到。");
  try {
    return mp3Response(request, new Uint8Array(await readFile(path)), "private, no-store");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new RequestError(404, "音频未找到。");
    throw error;
  }
});

export const GET = sendAudio;
export const HEAD = sendAudio;
