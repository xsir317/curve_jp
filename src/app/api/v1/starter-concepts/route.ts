import { z } from "zod";
import { trialContentEnabled } from "../../../../content/release-scope.ts";
import { NonBlankText } from "../../../../domain/fields.ts";
import { json, requestJson, RequestError, requireSession, route } from "../../../../server/http.ts";
import { getLearningCycle } from "../../../../server/learning.ts";
import { getStarterConcepts, StarterConceptError } from "../../../../server/starter-concepts.ts";

export const runtime = "nodejs";

const id = NonBlankText.max(128);
const ConceptRequest = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("complete"), id }),
  z.strictObject({ action: z.literal("revisit"), id }),
  z.strictObject({ action: z.literal("answer"), id, checkId: id, option: z.number().int().nonnegative() }),
]);

function learner(request: Request) {
  const { userId, profile } = requireSession(request);
  if (!profile) throw new RequestError(409, "请先完成学习设置。");
  if (!trialContentEnabled()) throw new RequestError(404, "起步课概念暂未开放。");
  if (!getLearningCycle().hasPassedExit(userId)) throw new RequestError(409, "请先完成平假名学习。");
  return userId;
}

export const GET = route((request: Request) => {
  const userId = learner(request);
  return json(getStarterConcepts().view(userId));
});

export const POST = route(async (request: Request) => {
  const userId = learner(request);
  const action = ConceptRequest.parse(await requestJson(request));
  try {
    return json(getStarterConcepts().act(userId, action));
  } catch (error) {
    if (error instanceof StarterConceptError) throw new RequestError(409, error.message);
    throw error;
  }
});
