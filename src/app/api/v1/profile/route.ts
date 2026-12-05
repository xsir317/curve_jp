import { z } from "zod";
import { advancedStudyLevels, getAdvancedCourseLevels } from "../../../../content/advanced-course.ts";
import { AvailableLearningStartingLevelSchema } from "../../../../domain/learning-start.ts";
import { accounts, json, requestJson, RequestError, requireSession, route, sessionView } from "../../../../server/http.ts";

export const runtime = "nodejs";
const ProfileRequest = z.strictObject({
  goals: z.array(z.string().max(32)).min(1).max(5),
  minutes: z.number().int().min(1).max(1440),
  domains: z.array(z.string().max(80)).max(12),
  showLearningActivity: z.boolean().optional(),
  startingLevel: z.union([AvailableLearningStartingLevelSchema, z.enum(advancedStudyLevels)]).optional(),
});

export const POST = route(async (request: Request) => {
  const { userId } = requireSession(request);
  const input = ProfileRequest.parse(await requestJson(request));
  if ((input.startingLevel === "N2" || input.startingLevel === "N1") && !getAdvancedCourseLevels().includes(input.startingLevel)) {
    throw new RequestError(400, `${input.startingLevel} 暂未开放为学习起点。`);
  }
  accounts().saveProfile(userId, input);
  return json(sessionView(request));
});
