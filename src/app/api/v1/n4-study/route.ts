import { z } from "zod";
import { json, requestJson, RequestError, route } from "../../../../server/http.ts";
import { getN4StudyService, lockedN4Study, N4StudyError } from "../../../../server/n4-study.ts";
import { n4StudyLearner } from "../../n4-study/access.ts";

export const runtime = "nodejs";

const identifier = z.string().min(1).max(160);
const step = { sessionId: z.uuid(), stepId: z.uuid() };
const Action = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("start"), lessonId: identifier }),
  z.strictObject({ action: z.literal("review") }),
  z.strictObject({ action: z.literal("next"), ...step }),
  z.strictObject({ action: z.literal("reveal"), ...step }),
  z.strictObject({ action: z.literal("answer"), ...step, attemptId: z.uuid(),
    answer: z.string().max(600), elapsedMs: z.number().int().nonnegative().max(86_400_000) }),
]);

export const GET = route((request: Request) => {
  const user = n4StudyLearner(request);
  return json(getN4StudyService()?.view(user) ?? lockedN4Study());
});

export const POST = route(async (request: Request) => {
  const user = n4StudyLearner(request);
  const input = Action.parse(await requestJson(request));
  const service = getN4StudyService();
  if (!service) throw new RequestError(404, "N4 课程暂未开放。");
  try {
    switch (input.action) {
      case "start": return json(service.start(user, input.lessonId));
      case "review": return json(service.review(user));
      case "answer": return json(service.answer(user, input));
      case "next": return json(service.next(user, input));
      case "reveal": return json(service.reveal(user, input));
    }
  } catch (error) {
    if (error instanceof N4StudyError) throw new RequestError(409, error.message);
    throw error;
  }
});
