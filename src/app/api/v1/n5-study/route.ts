import { z } from "zod";
import { json, requestJson, RequestError, route } from "../../../../server/http.ts";
import { getFormalStudyServices } from "../../../../server/formal-study-services.ts";
import { N5StudyError } from "../../../../server/n5-study.ts";
import { n5StudyLearner } from "../../n5-study/access.ts";

export const runtime = "nodejs";

const identifier = z.string().min(1).max(160);
const Action = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("start") }),
  z.strictObject({ action: z.literal("next"), sessionId: identifier, stepId: identifier }),
  z.strictObject({ action: z.literal("reveal"), sessionId: identifier, stepId: identifier }),
  z.strictObject({ action: z.literal("declare"), sessionId: identifier, stepId: identifier }),
  z.strictObject({ action: z.literal("answer"), sessionId: identifier, questionId: identifier, attemptId: z.uuid(),
    answer: z.string().max(240), elapsedMs: z.number().int().nonnegative().max(86_400_000) }),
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
      case "answer": {
        const { sessionId, questionId, attemptId, answer, elapsedMs } = input;
        return json(service.answer(userId, { sessionId, questionId, attemptId, answer, elapsedMs }));
      }
      case "next": {
        const { sessionId, stepId } = input;
        return json(service.next(userId, { sessionId, stepId }));
      }
      case "reveal": {
        const { sessionId, stepId } = input;
        return json(service.reveal(userId, { sessionId, stepId }));
      }
      case "declare": return json(service.declareMastered(userId, input));
    }
  } catch (error) {
    if (error instanceof N5StudyError) throw new RequestError(409, error.message);
    throw error;
  }
});
