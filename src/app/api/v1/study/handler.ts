import { z } from "zod";
import { getN3Course } from "../../../../content/n3-course.ts";
import { json, requestJson, RequestError, requireSession, route } from "../../../../server/http.ts";
import { getLearningCycle } from "../../../../server/learning.ts";
import { getN4StudyService } from "../../../../server/n4-study.ts";
import { getN5StudyService } from "../../../../server/n5-study.ts";
import type { KanaScript } from "../../../../server/kana-study.ts";
import { configuredRegularMaterial } from "../../../../server/regular-material.ts";

const StudyRequest = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("start"), mode: z.enum(["daily", "exit", "extra-review"]).optional() }),
  z.strictObject({
    action: z.literal("answer"), questionId: z.uuid(), answer: z.string().max(200).optional(),
    responseMs: z.number().int().min(0).max(86_400_000).optional(),
  }),
]);

function n4Available(userId: string) {
  try {
    return getN4StudyService()?.isEligible(userId) ?? false;
  } catch (error) {
    console.error("无法查询 N4 课程资格。", error);
    return false;
  }
}

function n3Available() {
  try {
    return Boolean(getN3Course());
  } catch (error) {
    console.error("无法加载 N3 开发课程。", error);
    return false;
  }
}

export function kanaStudyHandlers(script: KanaScript) {
  function learner(request: Request) {
    const { userId, profile } = requireSession(request);
    if (!profile) throw new RequestError(409, "请先完成学习设置。");
    return { userId, profile, cycle: getLearningCycle(script) };
  }

  return {
    GET: route((request: Request) => {
      const { userId, profile, cycle } = learner(request);
      const state = cycle.view(userId, profile.minutes);
      const formalStart = profile.startingLevel === "N5" || profile.startingLevel === "N4";
      const n5Available = formalStart || (state.progress.exitPassed && state.katakanaEligible);
      const n5StudyEnabled = n5Available && (getN5StudyService()?.isEligible(userId) ?? false);
      const n4StudyEnabled = script === "hiragana" && (profile.startingLevel === "N4" || n5StudyEnabled) && n4Available(userId);
      const n3StudyEnabled = script === "hiragana" && n3Available();
      return json({ ...state, n5StudyEnabled, n4StudyEnabled, ...(n3StudyEnabled && { n3StudyEnabled }),
        regularMaterialEnabled: state.katakanaEligible && Boolean(configuredRegularMaterial()) });
    }),
    POST: route(async (request: Request) => {
      const { userId, profile, cycle } = learner(request);
      const input = StudyRequest.parse(await requestJson(request));
      if (input.action === "start") return json({ state: cycle.start(userId, profile.minutes, input.mode), feedback: null });
      return json(cycle.answer(userId, profile.minutes, input.questionId, input.answer ?? "", input.responseMs ?? 0));
    }),
  };
}
