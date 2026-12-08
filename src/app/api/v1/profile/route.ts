import { z } from "zod";
import { getAdvancedCourseLevels } from "../../../../content/advanced-course.ts";
import { LearningStartingLevelSchema } from "../../../../domain/learning-start.ts";
import { FormalStudyLevelSchema } from "../../../../domain/formal-study.ts";
import { accounts, json, requestJson, RequestError, requireSession, route, sessionView } from "../../../../server/http.ts";

export const runtime = "nodejs";
const ProfileRequest = z.strictObject({
  goals: z.array(z.string().max(32)).min(1).max(5),
  minutes: z.number().int().min(1).max(1440),
  domains: z.array(z.string().max(80)).max(12),
  showLearningActivity: z.boolean().optional(),
  includeAdvancedElectives: z.boolean().optional(),
  supplementalLevels: z.array(FormalStudyLevelSchema).max(4).optional(),
  startingLevel: LearningStartingLevelSchema.optional(),
  changeStartingLevel: LearningStartingLevelSchema.optional(),
});

export const POST = route(async (request: Request) => {
  const { userId } = requireSession(request);
  const input = ProfileRequest.parse(await requestJson(request));
  const level = input.changeStartingLevel ?? input.startingLevel;
  if ((level === "N2" || level === "N1") && !getAdvancedCourseLevels().includes(level)) {
    throw new RequestError(400, `${level} 暂未开放为学习起点。`);
  }
  accounts().saveProfile(userId, input);
  return json(sessionView(request));
});
