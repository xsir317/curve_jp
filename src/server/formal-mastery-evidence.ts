import exclusions from "../content/n3-r1-evidence-exclusions.json" with { type: "json" };
import type { LearnerEvent } from "../domain/learner.ts";

const directGlossaryQuestions = new Set(exclusions.questionIds);

export function isUsableMasteryEvidence(evidence: LearnerEvent, origin: {
  source: string; contentVersion?: string | null; questionId?: string | null;
}): boolean {
  if (origin.source !== "n3-study" || origin.contentVersion !== exclusions.contentVersion ||
      !("outcome" in evidence) || evidence.dim !== "知义") return true;
  const oldContext = /^n3-study:(.+)$/u.exec(evidence.context ?? "")?.[1];
  const questionId = origin.questionId ?? oldContext;
  return questionId === undefined || !directGlossaryQuestions.has(questionId);
}
