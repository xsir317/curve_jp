import type { CourseCard, N4Question } from "./n4-study.ts";

export type N4StudyFeedback = { correct: boolean; message: string; accepted?: string[] };

export type N4StudyStep = { id: string; kind: "card"; card: CourseCard } | {
  id: string;
  kind: "question";
  question: Pick<N4Question, "id" | "kind" | "prompt" | "options" | "audio" | "audioClips">;
  feedback?: N4StudyFeedback;
};

export type N4StudyState = {
  phase: "locked" | "ready" | "active" | "done";
  modules: {
    id: string;
    title: string;
    lessons: { id: string; title: string; status: "locked" | "ready" | "active" | "done" }[];
  }[];
  due: number;
  newStudy?: { remaining: number; nextLessonSize: number };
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

export type N4StepRequest = { sessionId: string; stepId: string };
export type N4AnswerRequest = N4StepRequest & { attemptId: string; answer: string; elapsedMs: number };
export type N4StudyAction = { action: "start"; lessonId: string } | { action: "review" } | (
  { action: "answer" } & N4AnswerRequest
) | ({ action: "next" | "reveal" } & N4StepRequest);
