import { z } from "zod";
import { json, requestJson, RequestError, requireSession, route } from "../../../../server/http.ts";
import { getLearningCycle } from "../../../../server/learning.ts";
import { getN4StudyService } from "../../../../server/n4-study.ts";
import { getN5StudyService } from "../../../../server/n5-study.ts";
import type { KanaScript } from "../../../../server/kana-study.ts";
import { configuredRegularMaterial } from "../../../../server/regular-material.ts";

const StudyRequest = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("start"), mode: z.enum(["daily", "exit"]).optional() }),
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

export function kanaStudyHandlers(script: KanaScript) {
  function learner(request: Request) {
    const { userId, profile } = requireSession(request);
    if (!profile) throw new RequestError(409, "请先完成学习设置。");
    return { userId, minutes: profile.minutes, cycle: getLearningCycle(script) };
  }

  return {
    GET: route((request: Request) => {
      const { userId, minutes, cycle } = learner(request);
      const state = cycle.view(userId, minutes);
      const n5StudyEnabled = state.progress.exitPassed && state.katakanaEligible && Boolean(getN5StudyService());
      const n4StudyEnabled = script === "hiragana" && n5StudyEnabled && n4Available(userId);
      return json({ ...state, n5StudyEnabled, n4StudyEnabled, regularMaterialEnabled: state.katakanaEligible && Boolean(configuredRegularMaterial()) });
    }),
    POST: route(async (request: Request) => {
      const { userId, minutes, cycle } = learner(request);
      const input = StudyRequest.parse(await requestJson(request));
      if (input.action === "start") return json({ state: cycle.start(userId, minutes, input.mode), feedback: null });
      return json(cycle.answer(userId, minutes, input.questionId, input.answer ?? "", input.responseMs ?? 0));
    }),
  };
}
