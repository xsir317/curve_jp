import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { N3Question } from "../src/domain/n4-study.ts";

export const questionReceipt = "docs/reviews/2026-12-19-question-adoption.md";
const directory = "docs/reviews/2026-12-19-final-drafts";
export const questionSources = [questionReceipt, directory + "/blind.md", directory + "/answers.md"];

function rows(path: string, digest: string) {
  const text = readFileSync(new URL("../" + path, import.meta.url), "utf8").replace(/\r\n/gu, "\n");
  if (createHash("sha256").update(text).digest("hex") !== digest) throw new Error(path + " 与审定版本不符");
  return text.split("\n").filter(line => /^\| [CDEGHI]\d+ \|/u.test(line))
    .map(line => line.split("|").slice(1, -1).map(s => s.trim()));
}

function loadQuestions() {
  const prompts = rows(questionSources[1], "232ec5b17092caefea31f9f6a730785923d95c8a61fab6403230726b196ce08f");
  const answers = rows(questionSources[2], "4b63c121b303c0776f79210f7e693930dcf8f57576898d291244fb477be3aa33");
  const questions = new Map<string, Pick<N3Question, "prompt" | "options" | "accepted" | "feedback">>();
  for (const [index, [code, id, , answer, feedback]] of answers.entries()) {
    const [serial, text] = prompts[index];
    if (serial !== code || questions.has(id)) throw new Error(code + " 题号不匹配");
    const split = text.lastIndexOf("　");
    const choice = !code.startsWith("I");
    questions.set(id, { prompt: choice ? text.slice(0, split) : text, accepted: [answer], feedback,
      ...(choice && { options: text.slice(split + 1).split("／") }) });
  }
  if (questions.size !== 458) throw new Error("词汇定稿数量不符");
  return questions;
}

export const reviewedQuestions = loadQuestions();
export const advancedAuthoredIds = new Set([...readFileSync(new URL("../" + questionSources[2], import.meta.url), "utf8")
  .matchAll(/^\| [AF]\d+ \| (N[12]-M\d+-Q\d+) \|/gmu)].map(match => match[1]));

export function applyReviewedQuestion(question: N3Question): N3Question {
  const draft = reviewedQuestions.get(question.id);
  if (!draft) return question;
  if (draft.options ? question.kind !== "choice" || !draft.options.includes(draft.accepted[0])
    : question.kind !== "reading" || question.accepted.length !== 1 || question.accepted[0] !== draft.accepted[0]) {
    throw new Error(question.id + " 题型或读音判分与定稿不符");
  }
  const { distractors, ...rest } = question;
  return { ...rest, ...draft, accepted: [...draft.accepted], ...(draft.options && { options: [...draft.options] }) };
}
