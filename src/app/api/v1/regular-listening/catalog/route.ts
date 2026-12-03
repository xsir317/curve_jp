import { json, RequestError, route } from "../../../../../server/http.ts";
import { requireFixedListening } from "../access.ts";

export const runtime = "nodejs";

export const GET = route((request: Request) => {
  const { userId, listening } = requireFixedListening(request);
  const state = listening.view(userId);
  if (!state.eligible) throw new RequestError(404, "固定听力暂未开放。");
  return json(state);
});
