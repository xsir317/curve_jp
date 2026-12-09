import { z } from "zod";
import { getAdvancedStudyService } from "../../../../server/advanced-study.ts";
import { startsAtOrAbove } from "../../../../domain/learning-start.ts";
import { json, requestJson, RequestError, requireSession, route } from "../../../../server/http.ts";
import { getLearningCycle } from "../../../../server/learning.ts";
import { readFormalToday } from "../../../../server/formal-study-services.ts";
import { getN4StudyService } from "../../../../server/n4-study.ts";
import { getN3StudyService } from "../../../../server/n3-study.ts";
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

function n3Available(userId: string) {
  try {
    return getN3StudyService()?.isEligible(userId) ?? false;
  } catch (error) {
    console.error("无法加载 N3 开发课程。", error);
    return false;
  }
}

function advancedAvailable(userId: string) {
  try {
    return {
      ...(getAdvancedStudyService("N2")?.isEligible(userId) && { n2StudyEnabled: true }),
      ...(getAdvancedStudyService("N1")?.isEligible(userId) && { n1StudyEnabled: true }),
    };
  } catch (error) {
    console.error("无法加载高级开发课程。", error);
    return {};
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
      const skipStarter = startsAtOrAbove(profile.startingLevel, "N4");
      const n5StudyEnabled = getN5StudyService()?.isEligible(userId) ?? false;
      const n4StudyEnabled = script === "hiragana" && n4Available(userId);
      const n3StudyEnabled = script === "hiragana" && n3Available(userId);
      const advanced: { n2StudyEnabled?: boolean; n1StudyEnabled?: boolean } = script === "hiragana" ? advancedAvailable(userId) : {};
      let formalToday;
      if (script === "hiragana" && (n5StudyEnabled || n4StudyEnabled || n3StudyEnabled || advanced.n2StudyEnabled || advanced.n1StudyEnabled)) {
        try {
          formalToday = readFormalToday(userId);
        } catch (error) {
          console.error("无法查询今日正式课程安排。", error);
        }
      }
      return json({ ...state, ...(skipStarter && { starterEnabled: false, starterReviewEnabled: false }),
        n5StudyEnabled, n4StudyEnabled, ...(n3StudyEnabled && { n3StudyEnabled }),
        ...advanced, ...(formalToday && { formalToday }),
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
