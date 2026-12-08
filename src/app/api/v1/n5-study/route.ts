import { z } from "zod";
import { json, requestJson, RequestError, route } from "../../../../server/http.ts";
import { getFormalStudyServices } from "../../../../server/formal-study-services.ts";
import { N5StudyError } from "../../../../server/n5-study.ts";
import { n5StudyLearner } from "../../n5-study/access.ts";

export const runtime = "nodejs";

const identifier = z.string().min(1).max(160);
const elapsedMs = z.number().int().nonnegative().max(86_400_000);
const step = { sessionId: identifier, stepId: identifier, foregroundMs: elapsedMs.optional() };
const Action = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("start") }),
  z.strictObject({ action: z.literal("next"), ...step }),
  z.strictObject({ action: z.literal("reveal"), ...step }),
  z.strictObject({ action: z.literal("declare"), ...step }),
  z.strictObject({ action: z.literal("answer"), sessionId: identifier, questionId: identifier, attemptId: z.uuid(),
    answer: z.string().max(240), elapsedMs, timing: z.literal("foreground").optional() }),
]);

export const GET = route((request: Request) => {
  const userId = n5StudyLearner(request);
  return json(getFormalStudyServices().n5?.view(userId) ?? { phase: "locked" });
});

export const POST = route(async (request: Request) => {
  const userId = n5StudyLearner(request);
  const input = Action.parse(await requestJson(request));
  const service = getFormalStudyServices().n5;
  if (!service) throw new RequestError(404, "N5 日课暂未开放。");
  try {
    switch (input.action) {
      case "start": return json(service.start(userId));
      case "answer": return json(service.answer(userId, input));
      case "next": return json(service.next(userId, input));
      case "reveal": return json(service.reveal(userId, input));
      case "declare": return json(service.declareMastered(userId, input));
    }
  } catch (error) {
    if (error instanceof N5StudyError) throw new RequestError(409, error.message);
    throw error;
  }
});
