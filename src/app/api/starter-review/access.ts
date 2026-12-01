import { trialContentEnabled } from "../../../content/release-scope.ts";
import { RequestError, requireSession } from "../../../server/http.ts";
import { getLearningCycle } from "../../../server/learning.ts";
import { getStarterReview } from "../../../server/starter-review.ts";

export function starterReviewLearner(request: Request) {
  const { userId, profile } = requireSession(request);
  if (!profile) throw new RequestError(409, "请先完成学习设置。");
  if (!trialContentEnabled()) throw new RequestError(404, "起步期词汇复习暂未开放。");
  if (!getLearningCycle().hasPassedExit(userId)) throw new RequestError(409, "请先通过平假名出口测试。");
  return { userId, minutes: profile.minutes, review: getStarterReview() };
}
