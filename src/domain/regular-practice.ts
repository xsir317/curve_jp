export type RegularPracticeAction = "draft" | "revision" | "followup";

export type RegularProductionState =
  | { step: "draft" }
  | { step: "revision"; hint: string }
  | { step: "reviewed"; hint: string; correct: boolean; reference: { text: string; reading: string }; explanation: string };

export type RegularPracticeState = {
  production: RegularProductionState | null;
  followup: { topic: string; answer?: string } | null;
};
