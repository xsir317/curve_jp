import type { CourseCard, N4Question } from "./n4-study.ts";
import type { FormalStudyLevel } from "./formal-study.ts";

export type N4StudyFeedback = { correct: boolean; message: string; accepted?: string[] };

export type N4StudyStep = { id: string; kind: "card"; card: CourseCard; canDeclareMastered?: true; startsPractice?: true;
  reviewPreview?: true } | {
  id: string;
  kind: "question";
  question: Pick<N4Question, "id" | "kind" | "prompt" | "options" | "audio" | "audioClips"> & {
    level?: FormalStudyLevel;
    hint?: string;
    targetExpression?: true;
    consonantHint?: string;
    inputFormat?: "letter-order";
  };
  feedback?: N4StudyFeedback;
};

export type N4StudyState = {
  phase: "locked" | "ready" | "active" | "done";
  modules: {
    id: string;
    title: string;
    elective?: true;
    lessons: { id: string; title: string; status: "locked" | "ready" | "active" | "done" }[];
  }[];
  due: number;
  outstandingDue?: number;
  lowImportanceDue?: number;
  extraReviewAvailable?: true;
  reviewCompletedToday?: true;
  newStudy?: { remaining: number; nextLessonSize: number; timeAvailable?: boolean; continuing?: true };
  session?: {
    id: string;
    mode: "lesson" | "review";
    lessonId?: string;
    title: string;
    cursor: number;
    total: number;
    step: N4StudyStep;
  };
};

export type N4StepRequest = { sessionId: string; stepId: string; foregroundMs?: number };
export type N4AnswerRequest = Omit<N4StepRequest, "foregroundMs"> & { attemptId: string; answer: string; elapsedMs: number; timing?: "foreground" };
export type N4StudyAction = { action: "start"; lessonId: string } | { action: "review" | "extra-review" } | (
  { action: "answer" } & N4AnswerRequest
) | ({ action: "next" | "reveal" | "declare" } & N4StepRequest);
