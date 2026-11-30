import { json, RequestError, requireSession, route } from "../../../server/http.ts";
import { getLearningCycle } from "../../../server/learning.ts";

export const runtime = "nodejs";

export const GET = route((request: Request) => {
  const { userId, profile } = requireSession(request);
  if (!profile) throw new RequestError(409, "请先完成学习设置。");
  const cycle = getLearningCycle();
  if (new URL(request.url).searchParams.get("view") === "today") {
    return json({ today: cycle.todayActivity(userId) });
  }
  return json(cycle.learningOverview(userId));
});
