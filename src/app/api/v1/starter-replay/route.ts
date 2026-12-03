import { z } from "zod";
import { trialContentEnabled } from "../../../../content/release-scope.ts";
import { NonBlankText } from "../../../../domain/fields.ts";
import { json, requestJson, RequestError, requireSession, route } from "../../../../server/http.ts";
import { getLearningCycle } from "../../../../server/learning.ts";
import { getStarterReplay, StarterReplayError } from "../../../../server/starter-replay.ts";

export const runtime = "nodejs";

const Playback = z.strictObject({
  lessonId: NonBlankText.max(64),
  audio: z.array(NonBlankText.max(256)).min(2).max(3),
});

function learner(request: Request) {
  const { userId, profile } = requireSession(request);
  if (!profile) throw new RequestError(409, "请先完成学习设置。");
  if (!trialContentEnabled()) throw new RequestError(404, "起步课回放暂未开放。");
  if (!getLearningCycle().hasPassedExit(userId)) throw new RequestError(409, "请先完成平假名学习。");
  return userId;
}

export const GET = route((request: Request) => {
  const user = learner(request);
  return json(getStarterReplay().view(user));
});

export const POST = route(async (request: Request) => {
  const user = learner(request);
  const { lessonId, audio } = Playback.parse(await requestJson(request));
  try {
    getStarterReplay().record(user, lessonId, audio);
    return json({ recorded: true });
  } catch (error) {
    if (error instanceof StarterReplayError) throw new RequestError(409, error.message);
    throw error;
  }
});
