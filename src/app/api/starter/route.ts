import { z } from "zod";
import { loadContent } from "../../../content/load.ts";
import { getDatabase } from "../../../server/database.ts";
import { json, requestJson, RequestError, requireSession, route } from "../../../server/http.ts";
import { getLearningCycle } from "../../../server/learning.ts";
import { StarterStudy, StarterStudyError } from "../../../server/starter-study.ts";

export const runtime = "nodejs";

const step = { lessonId: z.string().max(64), version: z.number().int().nonnegative() };
const StarterRequest = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("start") }),
  z.strictObject({ action: z.literal("advance"), ...step }),
  z.strictObject({ action: z.literal("reread"), ...step }),
  z.strictObject({
    action: z.literal("answer"), ...step, answer: z.string().max(200),
    responseMs: z.number().int().min(0).max(86_400_000).optional(),
  }),
]);
let starter: StarterStudy | undefined;

function learner(request: Request) {
  const { userId, profile } = requireSession(request);
  if (!profile) throw new RequestError(409, "请先完成学习设置。");
  const eligible = getLearningCycle().hasPassedExit(userId);
  starter ??= new StarterStudy(getDatabase(), loadContent());
  return { userId, eligible, starter };
}

export const GET = route((request: Request) => {
  const { userId, eligible, starter } = learner(request);
  return json(starter.view(userId, eligible));
});

export const POST = route(async (request: Request) => {
  const { userId, eligible, starter } = learner(request);
  const action = StarterRequest.parse(await requestJson(request));
  try {
    return json(starter.act(userId, eligible, action));
  } catch (cause) {
    if (cause instanceof StarterStudyError) throw new RequestError(409, cause.message);
    throw cause;
  }
});
