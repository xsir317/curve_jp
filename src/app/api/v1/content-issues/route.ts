import { z } from "zod";
import { trialContentEnabled } from "../../../../content/release-scope.ts";
import { contentIssueInputLimit } from "../../../../domain/content-issue.ts";
import { FormalStudyLevelSchema } from "../../../../domain/formal-study.ts";
import { ContentIssueError, contentIssueKinds, getContentIssues } from "../../../../server/content-issues.ts";
import { getFormalStudyServices } from "../../../../server/formal-study-services.ts";
import { json, requestJson, RequestError, requireSession, route } from "../../../../server/http.ts";
import { getLearningCycle } from "../../../../server/learning.ts";

export const runtime = "nodejs";

const issueDetails = {
  kind: z.enum(contentIssueKinds),
  note: z.string().trim().max(200).optional(),
  input: z.strictObject({
    submitted: z.string().max(contentIssueInputLimit).optional(),
    draft: z.string().max(contentIssueInputLimit).optional(),
  }).optional(),
};
const StarterContentIssue = z.strictObject({
  lessonId: z.string().min(1).max(64),
  version: z.number().int().nonnegative(),
  ...issueDetails,
});
const FormalContentIssue = z.strictObject({
  scope: z.enum([...FormalStudyLevelSchema.options, "review"]),
  sessionId: z.string().min(1).max(160),
  stepId: z.string().min(1).max(160),
  ...issueDetails,
});

export const POST = route(async (request: Request) => {
  const { userId, profile } = requireSession(request);
  if (!profile) throw new RequestError(409, "请先完成学习设置。");

  const body = await requestJson(request);
  try {
    let created: boolean;
    if (body && typeof body === "object" && "scope" in body) {
      const input = FormalContentIssue.parse(body);
      const { scope, sessionId } = input;
      const services = getFormalStudyServices();
      const service = services[scope.toLowerCase() as Lowercase<typeof scope>];
      if (!service) throw new RequestError(404, "课程暂未开放。");
      const inSharedReview = scope !== "review" && scope !== "N5" && service.isEligible(userId) &&
        services.review.hasReviewSession(userId, scope, sessionId);
      const owner = inSharedReview ? services.review : service;
      created = getContentIssues().recordFormal(userId, input, () => owner.currentReportTarget(userId, input));
    } else {
      if (!trialContentEnabled()) throw new RequestError(404, "起步期课程暂未开放。");
      if (!getLearningCycle().hasPassedExit(userId)) throw new RequestError(409, "完成平假名学习后可以报告起步课内容。");
      created = getContentIssues().recordStarter(userId, StarterContentIssue.parse(body));
    }
    return json({ saved: true }, created ? 201 : 200);
  } catch (error) {
    if (error instanceof ContentIssueError) throw new RequestError(409, error.message);
    throw error;
  }
});
