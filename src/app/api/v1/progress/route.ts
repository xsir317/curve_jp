import { trialContentEnabled } from "../../../../content/release-scope.ts";
import { json, RequestError, requireSession, route } from "../../../../server/http.ts";
import { getLearningCycle } from "../../../../server/learning.ts";
import { getStarterReview } from "../../../../server/starter-review.ts";
import { getStarterStudy } from "../../../../server/starter-study.ts";
import type { LearningPhases } from "../../../../domain/study.ts";

export const runtime = "nodejs";

export const GET = route((request: Request) => {
  const { userId, profile } = requireSession(request);
  if (!profile) throw new RequestError(409, "请先完成学习设置。");
  const cycle = getLearningCycle();
  if (new URL(request.url).searchParams.get("view") === "today") {
    return json({ today: cycle.todayActivity(userId) });
  }
  const formalStudyLevel = profile.startingLevel === "beginner" ? undefined : profile.startingLevel;
  const { kana, katakana, ...overview } = cycle.learningOverview(userId, formalStudyLevel);
  let starter: LearningPhases["starter"] = null;
  if (!formalStudyLevel && trialContentEnabled()) {
    const { eligible, completed, total } = getStarterStudy().view(userId, kana.exitPassed);
    starter = { eligible, completed, total };
    if (eligible && completed > 0) {
      const { nextDue } = getStarterReview().view(userId, profile.minutes);
      if (nextDue && (!overview.n5.nextDue || nextDue < overview.n5.nextDue)) overview.n5.nextDue = nextDue;
    }
  }
  return json({ ...overview, ...(formalStudyLevel && { formalStudyLevel }),
    phases: { kana, starter, ...(katakana ? { katakana } : {}) } satisfies LearningPhases });
});
