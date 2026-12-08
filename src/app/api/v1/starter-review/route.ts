import { z } from "zod";
import { wordPracticeDimensions } from "../../../../domain/study.ts";
import { json, requestJson, RequestError, route } from "../../../../server/http.ts";
import { StarterReviewError } from "../../../../server/starter-review.ts";
import { starterReviewLearner } from "../../starter-review/access.ts";

export const runtime = "nodejs";

const ReviewRequest = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("start"), focus: z.enum(wordPracticeDimensions).optional(), grouped: z.boolean().optional() }),
  z.strictObject({ action: z.literal("continue-preview"), previewId: z.uuid() }),
  z.strictObject({ action: z.literal("declare"), itemId: z.string().min(1).max(128) }),
  z.strictObject({
    action: z.literal("answer"), questionId: z.uuid(), answer: z.string().max(200),
    responseMs: z.number().int().min(0).max(86_400_000).optional(),
  }),
]);

export const GET = route((request: Request) => {
  const { userId, minutes, review } = starterReviewLearner(request);
  return json(review.view(userId, minutes));
});

export const POST = route(async (request: Request) => {
  const { userId, minutes, review } = starterReviewLearner(request);
  const action = ReviewRequest.parse(await requestJson(request));
  if (action.action === "start") return json({ state: review.start(userId, minutes, action.focus, action.grouped), feedback: null });
  try {
    if (action.action === "continue-preview") return json({ state: review.continuePreview(userId, action.previewId), feedback: null });
    if (action.action === "declare") return json(review.declare(userId, minutes, action.itemId));
    return json(review.answer(userId, minutes, action.questionId, action.answer, action.responseMs ?? null));
  } catch (error) {
    if (error instanceof StarterReviewError) throw new RequestError(409, error.message);
    throw error;
  }
});
