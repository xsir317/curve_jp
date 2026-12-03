import { getFixedListening } from "../../../../server/fixed-listening.ts";
import { RequestError, requireSession } from "../../../../server/http.ts";

export function requireFixedListening(request: Request) {
  const { userId, profile } = requireSession(request);
  if (!profile) throw new RequestError(409, "请先完成学习设置。");
  const listening = getFixedListening();
  if (!listening) throw new RequestError(404, "固定听力暂未开放。");
  return { userId, listening };
}
