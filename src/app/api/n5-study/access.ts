import { RequestError, requireSession } from "../../../server/http.ts";

export function n5StudyLearner(request: Request) {
  const { userId, profile } = requireSession(request);
  if (!profile) throw new RequestError(409, "请先完成学习设置。");
  return userId;
}
