import { readFile } from "node:fs/promises";
import { getN4AudioPath } from "../../../../../content/n4-course.ts";
import { checkAudioAccessRate } from "../../../../../server/access-limits.ts";
import { RequestError, route } from "../../../../../server/http.ts";
import { getN4StudyService } from "../../../../../server/n4-study.ts";
import { mp3Response } from "../../../../../web/mp3-response.ts";
import { courseStudyLearner } from "../../../course-study-access.ts";

export const runtime = "nodejs";

type AudioContext = { params: Promise<{ asset: string }> };

const sendAudio = route(async (request: Request, { params }: AudioContext) => {
  const user = courseStudyLearner(request, "audio");
  const { asset } = await params;
  const binding = getN4StudyService()?.audioReference(user, asset);
  const path = binding && getN4AudioPath(binding.reference, binding.revision);
  if (!binding || !path) throw new RequestError(404, "音频未找到。");
  checkAudioAccessRate(user, binding.revision ?? binding.reference, request.method);
  try {
    return mp3Response(request, new Uint8Array(await readFile(path)), "private, no-store");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new RequestError(404, "音频未找到。");
    throw error;
  }
});

export const GET = sendAudio;
export const HEAD = sendAudio;
