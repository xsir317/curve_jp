import { z } from "zod";
import { getFixedListening } from "../../../../server/fixed-listening.ts";
import { json, requestJson, RequestError, requireSession, route } from "../../../../server/http.ts";

export const runtime = "nodejs";

const Answer = z.strictObject({ itemId: z.string().min(1).max(128), optionIndex: z.number().int().nonnegative() });

export const POST = route(async (request: Request) => {
  const { userId, profile } = requireSession(request);
  if (!profile) throw new RequestError(409, "请先完成学习设置。");
  const listening = getFixedListening();
  if (!listening) throw new RequestError(404, "固定听力暂未开放。");
  const { itemId, optionIndex } = Answer.parse(await requestJson(request));
  const result = listening.prepare(userId, itemId, optionIndex);
  if (!result) throw new RequestError(404, "这个听前预习尚未开放。");
  return json(result);
});
