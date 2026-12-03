import { after } from "next/server";
import { z } from "zod";
import { json, requestJson, RequestError, requireSession, route } from "../../../../server/http.ts";
import { getRegularMaterialService } from "../../../../server/regular-material.ts";
import { RegularMaterialError, type RegularMaterialJob } from "../../../../server/regular-material-service.ts";

export const runtime = "nodejs";
export const maxDuration = 200;

const Action = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("prepare") }),
  z.strictObject({ action: z.literal("start") }),
  z.strictObject({ action: z.literal("show-text"), lessonId: z.uuid() }),
  z.strictObject({ action: z.literal("answer"), lessonId: z.uuid(), index: z.number().int().min(0).max(2), optionId: z.string().min(1).max(160) }),
  z.strictObject({ action: z.literal("complete"), lessonId: z.uuid() }),
]);

function learner(request: Request) {
  const { userId, profile } = requireSession(request);
  if (!profile) throw new RequestError(409, "请先完成学习设置。");
  return userId;
}

export const GET = route((request: Request) => {
  const user = learner(request);
  return json(getRegularMaterialService()?.view(user) ?? { phase: "locked", lesson: null });
});

export const POST = route(async (request: Request) => {
  const user = learner(request);
  const input = Action.parse(await requestJson(request));
  const service = getRegularMaterialService();
  if (!service || service.view(user).phase === "locked") throw new RequestError(404, "常规期阅读暂未开放。");
  try {
    let job: RegularMaterialJob | null;
    switch (input.action) {
      case "start": return json(service.start(user));
      case "show-text": return json(service.showText(user, input.lessonId));
      case "answer": return json(service.answer(user, input.lessonId, input.index, input.optionId));
      case "prepare": job = service.prepare(user); break;
      case "complete": job = service.complete(user, input.lessonId); break;
    }
    if (job) after(job);
    return json(service.view(user), job ? 202 : 200);
  } catch (error) {
    if (error instanceof RegularMaterialError) throw new RequestError(409, error.message);
    throw error;
  }
});
