import { JlptLevel, type KnowledgePoint, type MasteryDimension } from "./content.ts";

export const FormalStudyLevelSchema = JlptLevel;
export type FormalStudyLevel = (typeof FormalStudyLevelSchema.options)[number];
export type FormalStudyAnswerMode = "exact" | "kana" | "japanese";

export type FormalStudyExample = {
  text: string;
  reading: string;
  meaning: string;
  role?: string;
  audio?: string;
};

export type FormalStudyCard = {
  id: string;
  kind: "vocabulary" | "grammar" | "kanji" | "contrast" | "scene";
  title: string;
  explanation: string;
  examples: FormalStudyExample[];
  pointIds?: string[];
  prerequisites: string[];
  confusable?: string[];
  composedOf?: string[];
  reading?: string;
  meaning?: string;
  audio?: string;
  requiresKatakana?: boolean;
  importance?: "high" | "normal" | "low";
  zhRelation?: Extract<KnowledgePoint, { type: "word" }>["zh_relation"];
  zhTrap?: string;
};

export function isAdvancedElectiveCard(card: Pick<FormalStudyCard, "kind" | "importance">) {
  return card.kind === "vocabulary" && card.importance === "low";
}

export type FormalStudyQuestion = {
  id: string;
  cardId: string;
  level: FormalStudyLevel;
  contentVersion: string;
  lessonId?: string;
  kind: "choice" | "text" | "reading";
  prompt: string;
  hint?: string;
  feedback: string;
  options?: string[];
  distractors?: string[];
  accepted: string[];
  wholeReading?: string;
  answerMode: FormalStudyAnswerMode;
  item: string;
  dimension: MasteryDimension;
  evidence?: "weak";
  spotCheckFor?: string;
  estimatedSeconds: number;
  audio?: string;
  audioClips?: { role?: string; audio: string }[];
};

export type FormalStudyLesson = {
  id: string;
  title: string;
  cards: FormalStudyCard[];
  questions: FormalStudyQuestion[];
};

export type FormalStudyModule = { id: string; title: string; lessons: FormalStudyLesson[] };

export type FormalStudyCourse = {
  level: FormalStudyLevel;
  version: string;
  planning: "daily" | "lessons";
  modules: FormalStudyModule[];
  audioVersions: Readonly<Record<string, string>>;
};
