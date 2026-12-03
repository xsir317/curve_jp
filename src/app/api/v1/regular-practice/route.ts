import { z } from "zod";
import { json, requestJson, RequestError, requireSession, route } from "../../../../server/http.ts";
import { getRegularPracticeService, RegularPracticeError } from "../../../../server/regular-practice.ts";

export const runtime = "nodejs";
export const maxDuration = 90;

const Input = z.strictObject({
  action: z.enum(["draft", "revision", "followup"]),
  lessonId: z.uuid(),
  input: z.string().max(240).refine((value) => value.trim().length > 0),
});

function learner(request: Request) {
  const { userId, profile } = requireSession(request);
  if (!profile) throw new RequestError(409, "请先完成学习设置。");
  return userId;
}

export const GET = route((request: Request) => {
  const user = learner(request);
  const id = z.uuid().parse(new URL(request.url).searchParams.get("lesson"));
  try {
    return json(getRegularPracticeService()?.view(user, id) ?? { production: null, followup: null });
  } catch (error) {
    if (error instanceof RegularPracticeError) throw new RequestError(409, error.message);
    throw error;
  }
});

export const POST = route(async (request: Request) => {
  const user = learner(request);
  const { action, lessonId, input } = Input.parse(await requestJson(request));
  const service = getRegularPracticeService();
  if (!service) throw new RequestError(404, "阅读练习暂未开放。");
  try {
    return json(await service.submit(user, lessonId, action, input));
  } catch (error) {
    if (error instanceof RegularPracticeError) throw new RequestError(409, error.message);
    throw error;
  }
});
