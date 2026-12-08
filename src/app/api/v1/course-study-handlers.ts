import { z } from "zod";
import type { FormalStudyLevel } from "../../../domain/formal-study.ts";
import type { N4StudyState } from "../../../domain/n4-study-session.ts";
import { json, requestJson, RequestError, route } from "../../../server/http.ts";
import { CourseStudyError, type CourseStudyService } from "../../../server/formal-lesson-study.ts";
import { courseStudyLearner } from "../course-study-access.ts";

const identifier = z.string().min(1).max(160);
const step = { sessionId: z.uuid(), stepId: z.uuid() };
const elapsedMs = z.number().int().nonnegative().max(86_400_000);
const timedStep = { ...step, foregroundMs: elapsedMs.optional() };
const Action = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("start"), lessonId: identifier }),
  z.strictObject({ action: z.literal("review") }),
  z.strictObject({ action: z.literal("extra-review") }),
  z.strictObject({ action: z.literal("next"), ...timedStep }),
  z.strictObject({ action: z.literal("reveal"), ...timedStep }),
  z.strictObject({ action: z.literal("declare"), ...timedStep }),
  z.strictObject({ action: z.literal("answer"), ...step, attemptId: z.uuid(),
    answer: z.string().max(600), elapsedMs, timing: z.literal("foreground").optional() }),
]);

export function courseStudyHandlers(
  level: Exclude<FormalStudyLevel, "N5"> | "review",
  getService: () => CourseStudyService | null,
  closedState?: () => N4StudyState,
  getSharedReview?: () => CourseStudyService,
) {
  const unavailable = () => new RequestError(404, `${level} 课程暂未开放。`);
  const legacyLevel = level === "review" ? undefined : level;
  const sharedFor = (service: CourseStudyService, user: string) =>
    legacyLevel && service.isEligible(user) ? getSharedReview?.() : undefined;
  function view(service: CourseStudyService, user: string, shared = sharedFor(service, user)) {
    if (shared?.hasReviewSession(user, legacyLevel)) return shared.view(user);
    const state = service.view(user);
    return state.due > 0 && service.isLessonPaused(user) && shared?.hasReviewSession(user) ? { ...state, due: 0 } : state;
  }
  return {
    GET: route((request: Request) => {
      const user = courseStudyLearner(request);
      const service = getService();
      if (service) return json(view(service, user));
      if (closedState) return json(closedState());
      throw unavailable();
    }),
    POST: route(async (request: Request) => {
      const user = courseStudyLearner(request);
      const input = Action.parse(await requestJson(request));
      const service = getService();
      if (!service) throw unavailable();
      const shared = sharedFor(service, user);
      const routed = shared && "sessionId" in input && shared.hasReviewSession(user, legacyLevel, input.sessionId) ? shared : service;
      try {
        switch (input.action) {
          case "start": {
            if (shared?.hasReviewSession(user, legacyLevel)) throw new CourseStudyError("请先完成当前复习。");
            return json(service.start(user, input.lessonId));
          }
          case "review": {
            if (shared && (shared.hasReviewSession(user, legacyLevel) || service.isLessonPaused(user))) {
              return json(shared.review(user, false, legacyLevel));
            }
            return json(service.review(user));
          }
          case "extra-review": {
            if (level !== "review") throw new RequestError(400, "请从今日复习开始加练。");
            return json(service.review(user, true));
          }
          case "answer": return json(routed.answer(user, input));
          case "next": {
            const state = routed.next(user, input);
            return json(routed !== service && !state.session ? view(service, user, shared) : state);
          }
          case "reveal": return json(routed.reveal(user, input));
          case "declare": return json(service.declareMastered(user, input));
        }
      } catch (error) {
        if (error instanceof CourseStudyError) throw new RequestError(409, error.message);
        throw error;
      }
    }),
  };
}
