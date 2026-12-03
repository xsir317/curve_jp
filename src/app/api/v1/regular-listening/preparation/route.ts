import { z } from "zod";
import { json, requestJson, RequestError, route } from "../../../../../server/http.ts";
import { requireFixedListening } from "../access.ts";

export const runtime = "nodejs";

const Answer = z.strictObject({ itemId: z.string().min(1).max(128), optionIndex: z.number().int().nonnegative() });

export const POST = route(async (request: Request) => {
  const { userId, listening } = requireFixedListening(request);
  const { itemId, optionIndex } = Answer.parse(await requestJson(request));
  const result = listening.prepare(userId, itemId, optionIndex);
  if (!result) throw new RequestError(404, "这个听前预习尚未开放。");
  return json(result);
});
