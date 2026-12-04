import type { MasteryDimension } from "./content.ts";

type ReviewQuestion = {
  kind: string;
  dimension: MasteryDimension;
  prompt: string;
};

const directGlossaryPrompt = /^「([^」]+)（[^）]+）」在本课学的是哪一个意思？$/u;

export function isFormalReviewQuestionEligible(question: ReviewQuestion): boolean {
  if (question.kind !== "choice" || question.dimension !== "知义") return true;

  // The released glossary template shows the headword alongside its reading before asking for a Chinese gloss.
  const headword = directGlossaryPrompt.exec(question.prompt)?.[1];
  return headword === undefined || !/\p{Script=Han}/u.test(headword);
}

export function selectFormalReviewChoices(question: {
  kind: string;
  accepted: readonly string[];
  options?: readonly string[];
  distractors?: readonly string[];
}, chooseIndex: (length: number) => number): string[] | undefined {
  if (question.kind !== "choice" || !question.distractors) return question.options?.slice();
  const alternatives = [...new Set(question.distractors)].filter((answer) => !question.accepted.includes(answer));
  if (question.accepted.length !== 1 || alternatives.length < 3) return question.options?.slice();
  const options = [...question.accepted];
  for (let pick = 0; pick < 3; pick++) options.push(...alternatives.splice(chooseIndex(alternatives.length), 1));
  return options;
}
