export type FixedListeningCard = {
  id: string;
  title: string;
  version: string;
  audio: string;
  playedAt: string | null;
  hasExercises?: true;
};

export type FixedListeningPreparation = {
  id: string;
  form: string;
  reading: string;
  meaning: string;
  usage: string;
  prompt: string;
  options: readonly string[];
};
export type FixedListeningView = {
  eligible: boolean;
  materials: FixedListeningCard[];
  preparation?: FixedListeningPreparation[];
};
export type FixedListeningExercise = { prompt: string; accepted: string[]; options?: string[] };
export type FixedListeningTranscript = { text: string; reading: string; zh: string; exercises?: FixedListeningExercise[] };
