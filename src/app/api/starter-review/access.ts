import { trialContentEnabled } from "../../../content/release-scope.ts";
import { startsAtOrAbove } from "../../../domain/learning-start.ts";
import { RequestError, requireSession } from "../../../server/http.ts";
import { getLearningCycle } from "../../../server/learning.ts";
import { getStarterReview } from "../../../server/starter-review.ts";

export function starterReviewLearner(request: Request, kind?: "audio") {
  const { userId, profile } = requireSession(request, kind);
  if (!profile) throw new RequestError(409, "请先完成学习设置。");
  if (startsAtOrAbove(profile.startingLevel, "N4")) throw new RequestError(409, "当前学习起点已跳过起步期。");
  if (!trialContentEnabled()) throw new RequestError(404, "起步课复习暂未开放。");
  if (!getLearningCycle().hasPassedExit(userId)) throw new RequestError(409, "请先完成平假名学习。");
  return { userId, minutes: profile.minutes, review: getStarterReview() };
}
