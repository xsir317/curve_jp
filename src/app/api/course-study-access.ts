import { RequestError, requireSession } from "../../server/http.ts";

export function courseStudyLearner(request: Request, kind?: "audio") {
  const { userId, profile } = requireSession(request, kind);
  if (!profile) throw new RequestError(409, "请先完成学习设置。");
  return userId;
}
