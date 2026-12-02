export type FixedListeningCard = {
  id: string;
  title: string;
  version: string;
  audio: string;
  playedAt: string | null;
};

export type FixedListeningView = { eligible: boolean; materials: FixedListeningCard[] };
export type FixedListeningTranscript = { text: string; reading: string; zh: string };
