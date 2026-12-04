import { z } from "zod";
import type { N4StudyState } from "../../../domain/n4-study-session.ts";
import { json, requestJson, RequestError, route } from "../../../server/http.ts";
import { CourseStudyError, type CourseStudyService } from "../../../server/n4-study.ts";
import { courseStudyLearner } from "../course-study-access.ts";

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

export function courseStudyHandlers(
  level: "N4" | "N3",
  getService: () => CourseStudyService | null,
  closedState?: () => N4StudyState,
) {
  const unavailable = () => new RequestError(404, `${level} 课程暂未开放。`);
  return {
    GET: route((request: Request) => {
      const user = courseStudyLearner(request);
      const service = getService();
      if (service) return json(service.view(user));
      if (closedState) return json(closedState());
      throw unavailable();
    }),
    POST: route(async (request: Request) => {
      const user = courseStudyLearner(request);
      const input = Action.parse(await requestJson(request));
      const service = getService();
      if (!service) throw unavailable();
      try {
        switch (input.action) {
          case "start": return json(service.start(user, input.lessonId));
          case "review": return json(service.review(user));
          case "answer": return json(service.answer(user, input));
          case "next": return json(service.next(user, input));
          case "reveal": return json(service.reveal(user, input));
        }
      } catch (error) {
        if (error instanceof CourseStudyError) throw new RequestError(409, error.message);
        throw error;
      }
    }),
  };
}
