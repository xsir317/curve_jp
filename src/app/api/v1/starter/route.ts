import { after } from "next/server.js";
import { z } from "zod";
import { trialContentEnabled } from "../../../../content/release-scope.ts";
import { startsAtOrAbove } from "../../../../domain/learning-start.ts";
import { json, requestJson, RequestError, requireSession, route } from "../../../../server/http.ts";
import { getLearningCycle } from "../../../../server/learning.ts";
import { getRegularMaterialService } from "../../../../server/regular-material.ts";
import { getStarterStudy, StarterStudyError } from "../../../../server/starter-study.ts";

export const runtime = "nodejs";
export const maxDuration = 200;

const step = { lessonId: z.string().max(64), version: z.number().int().nonnegative() };
const StarterRequest = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("start") }),
  z.strictObject({ action: z.literal("start-optional") }),
  z.strictObject({ action: z.literal("advance"), ...step }),
  z.strictObject({ action: z.literal("reread"), ...step }),
  z.strictObject({ action: z.literal("reveal"), ...step }),
  z.strictObject({ action: z.literal("lookup"), itemId: z.string().min(1).max(128), ...step }),
  z.strictObject({
    action: z.literal("answer"), ...step, answer: z.string().max(200),
    responseMs: z.number().int().min(0).max(86_400_000).optional(),
  }),
]);
function learner(request: Request) {
  const { userId, profile } = requireSession(request);
  if (!profile) throw new RequestError(409, "请先完成学习设置。");
  if (!trialContentEnabled()) throw new RequestError(404, "起步期课程暂未开放。");
  const eligible = !startsAtOrAbove(profile.startingLevel, "N4") && getLearningCycle().hasPassedExit(userId);
  return { userId, eligible, starter: getStarterStudy() };
}

export const GET = route((request: Request) => {
  const { userId, eligible, starter } = learner(request);
  return json(starter.view(userId, eligible));
});

export const POST = route(async (request: Request) => {
  const { userId, eligible, starter } = learner(request);
  const action = StarterRequest.parse(await requestJson(request));
  try {
    const state = starter.act(userId, eligible, action);
    if (action.action === "advance" && state.lesson?.step.kind === "complete") {
      const regular = getRegularMaterialService();
      if (regular) after(async () => { await regular.prepare(userId)?.(); });
    }
    return json(state);
  } catch (cause) {
    if (cause instanceof StarterStudyError) throw new RequestError(409, cause.message);
    throw cause;
  }
});
