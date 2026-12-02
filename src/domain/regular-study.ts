export type RegularInputPhase = "locked" | "unavailable" | "idle" | "preparing" | "failed" | "ready" | "active" | "done";

export type RegularInputLesson = {
  id: string;
  step: "read" | "practice";
  kind: "sentence" | "dialogue" | "passage";
  lines: { text: string; reading: string }[];
  comprehension: {
    prompt: string;
    options: { id: string; label: string }[];
    selected?: string;
    correct?: boolean;
    correctOption?: string;
  }[];
  productionPrompt?: string;
};

export type RegularDaySummary = {
  day: string;
  comprehension: { correct: number; answered: number };
  introduced: string[];
  verified: string[];
  missedReviews: string[];
  help: string[];
};

export type RegularInputState = { phase: RegularInputPhase; lesson: RegularInputLesson | null; summary?: RegularDaySummary };
