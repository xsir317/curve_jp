import { z } from "zod";
import { trialContentEnabled } from "../../../../content/release-scope.ts";
import { ContentIssueError, contentIssueKinds, getContentIssues } from "../../../../server/content-issues.ts";
import { json, requestJson, RequestError, requireSession, route } from "../../../../server/http.ts";
import { getLearningCycle } from "../../../../server/learning.ts";

export const runtime = "nodejs";

const ContentIssue = z.strictObject({
  lessonId: z.string().min(1).max(64),
  version: z.number().int().nonnegative(),
  kind: z.enum(contentIssueKinds),
  note: z.string().trim().max(200).optional(),
});

export const POST = route(async (request: Request) => {
  const { userId, profile } = requireSession(request);
  if (!profile) throw new RequestError(409, "请先完成学习设置。");
  if (!trialContentEnabled()) throw new RequestError(404, "起步期课程暂未开放。");
  if (!getLearningCycle().hasPassedExit(userId)) throw new RequestError(409, "完成平假名学习后可以报告起步课内容。");

  const input = ContentIssue.parse(await requestJson(request));
  try {
    const created = getContentIssues().recordStarter(userId, input);
    return json({ saved: true }, created ? 201 : 200);
  } catch (error) {
    if (error instanceof ContentIssueError) throw new RequestError(409, error.message);
    throw error;
  }
});
