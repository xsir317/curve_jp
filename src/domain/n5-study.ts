export type N5StudyExample = { text: string; reading: string; translation: string; audio?: string };

export type N5StudyResource = {
  id: string;
  title: string;
  body: string;
  examples?: N5StudyExample[];
  checks?: { prompt: string; accepted: string[]; options?: string[] }[];
};

export type N5StudyQuestion = {
  id: string;
  prompt: string;
  targetExpression?: true;
  consonantHint?: string;
  hint?: string;
  kind: "choice" | "input";
  options?: { id: string; label: string }[];
  audio?: string;
};

export type N5StudyStep = {
  id: string;
  kind: "learn" | "practice" | "review";
  title: string;
  reading?: string;
  meaning?: string;
  audio?: string;
  explanation?: string;
  examples?: N5StudyExample[];
  canDeclareMastered?: true;
  reviewPreview?: true;
  startsPractice?: true;
  question?: N5StudyQuestion;
  feedback?: { correct: boolean; message: string; answer?: string };
};

export type N5StudyState = {
  phase: "locked" | "ready" | "active" | "done";
  day?: string;
  budgetMinutes?: number;
  remainingNewItems?: number;
  katakanaPending?: boolean;
  progress?: { covered: number; mastered: number; total: number };
  session?: { id: string; completed: number; total: number; estimatedSeconds: number; step: N5StudyStep };
  resources?: N5StudyResource[];
};

export type N5StudyAnswer = { sessionId: string; questionId: string; attemptId: string; answer: string; elapsedMs: number; timing?: "foreground" };
export type N5StudyNext = { sessionId: string; stepId: string; foregroundMs?: number };
export type N5StudyAction = { action: "start" } | ({ action: "next" | "reveal" | "declare" } & N5StudyNext) | ({ action: "answer" } & N5StudyAnswer);
