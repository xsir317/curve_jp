import type { KanaConceptLesson, MasteryDimension, StarterTextReading } from "./content.ts";
import type { LearningStartingLevel } from "./learning-start.ts";
import type { FormalStudyLevel } from "./formal-study.ts";

export type Profile = {
  goals: string[];
  minutes: number;
  domains: string[];
  showLearningActivity: boolean;
  includeAdvancedElectives?: boolean;
  supplementalLevels?: FormalStudyLevel[];
  startingLevel?: LearningStartingLevel;
  formalStartingLevel?: "N3" | "N2" | "N1";
};

export type Account = {
  username: string;
  profile: Profile | null;
};

export type KanaReadingFocus = {
  kana: string;
  isolatedReading: string;
  particleReading: string;
  role: string;
  word: { kana: string; romaji: string; meaning: string };
  example?: { kana: string; romaji: string; meaning: string; audio?: string };
  reminder?: string;
};

export type SokuonFocus = Pick<KanaConceptLesson["body"], "title" | "paragraphs"> & {
  id: string;
  examples: { kana: string; text: string; meaning: string; audio: string }[];
};

export type Question = {
  id: string;
  kind: "learn" | "read" | "listen" | "contrast" | "word" | "exit";
  reviewPreview?: true;
  prompt?: string;
  reading?: string;
  audio?: string;
  options?: string[];
  origin?: string;
  hint?: string;
  pairedKana?: string;
  meaning?: string;
  readingFocus?: KanaReadingFocus;
  sokuon?: SokuonFocus;
};

export type FormalToday = {
  review: {
    available: number; outstanding: number; inProgress?: true; sharedInProgress?: true;
    extraAvailable?: true; completedToday?: true;
  };
  newStudyAvailable: boolean;
  lessonInProgress?: true;
};

export type StudyState = {
  day: string;
  starterEnabled: boolean;
  starterReviewEnabled?: boolean;
  katakanaEligible: boolean;
  regularMaterialEnabled?: boolean;
  formalToday?: FormalToday;
  due: number;
  newItems: number;
  dailyCompleted: boolean;
  kanaBudget?: { remainingSeconds: number; exhausted: boolean; extraReviewAvailable: boolean };
  exitResult: null | { correct: number; total: number; averageMs: number; passed: boolean };
  lesson: { id: string; mode: "daily" | "exit"; position: number; total: number; question: Question | null } | null;
  progress: {
    recognition: number;
    listening: number;
    recognitionVerified: number;
    listeningVerified: number;
    total: number;
    nextDue: string | null;
    reviewed: number;
    learned: number;
    levelReady: boolean;
    exitPassed: boolean;
    kanaGraduated: boolean;
  };
};

export type StudyFeedback = {
  correct: boolean;
  answer: string;
  hint?: string;
  audio?: string;
  readingFocus?: KanaReadingFocus;
};

export type StudyResult = { state: StudyState; feedback: StudyFeedback | null };

export type LearningActivityDay = {
  date: string;
  newItems: number;
  answers: number;
  reviews: number;
  intensity: 0 | 1 | 2 | 3 | 4;
};

export type LearningActivity = {
  today: LearningActivityDay;
  days: LearningActivityDay[];
};

export type ProgressItemState = "mastered" | "learning" | "unlearned" | "unavailable";
export const wordPracticeDimensions = ["读音", "听辨", "产出"] as const;
export type WordPracticeDimension = (typeof wordPracticeDimensions)[number];
export type ProgressItem = { id: string; label: string; detail?: string; state: ProgressItemState };
export type ProgressCounts = Record<ProgressItemState, number> & { total: number };

export type N5ProgressGroup = ProgressCounts & {
  id: "hiragana" | "katakana" | "words" | "grammar" | "kanji";
  label: string;
  dimensions: { label: MasteryDimension; mastered: number; total: number }[];
  items: ProgressItem[];
  wordPractice?: { dimension: WordPracticeDimension; comparedWith: WordPracticeDimension; fewer: number };
};

export type N5Progress = ProgressCounts & {
  percent: number;
  nextDue: string | null;
  groups: N5ProgressGroup[];
};

export type TodayActivityResult = { today: LearningActivityDay };
export type LearningPhases = {
  kana: Pick<StudyState["progress"],
    "total" | "recognitionVerified" | "listeningVerified" | "levelReady" | "exitPassed" | "kanaGraduated">;
  starter: { eligible: boolean; completed: number; total: number } | null;
  katakana?: LearningPhases["kana"] | null;
};
export type FormalStudyProgress = {
  dimensions: { dimension: MasteryDimension; assessed: number; mastered: number }[];
  comparison?: { strength: MasteryDimension; weakness: MasteryDimension; comparable: number; fewer: number };
};
export type LearningOverviewResult = { activity: LearningActivity; n5: N5Progress; phases: LearningPhases;
  formalStudy?: FormalStudyProgress; formalStudyLevel?: FormalStudyLevel };

export type DialogueLine = { reading: string; zh: string; audio: string };
export type StarterConceptCard = {
  id: string;
  title: string;
  body: string;
  examples: DialogueLine[];
  check: { id: string; prompt: string; options: string[] } | null;
  state: "unread" | "read";
  suggested: "learn" | "revisit" | null;
  lessonIds: string[];
};
export type StarterReferenceItem = { id: string; kind: "word" | "grammar"; label: string; meaning: string };
export type StarterConceptState = {
  concepts: StarterConceptCard[];
  explanations?: StarterReferenceItem[];
  readings?: Pick<StarterTextReading, "id" | "title" | "lines">[];
};
export type StarterReplayItem = { lessonId: string; title: string; playedAt: string; audio: string[] };
export type StarterReplayState = { replays: StarterReplayItem[] };
export type StarterConceptResult = { state: StarterConceptState; correct?: boolean };
export type StarterConceptAction = { id: string } & (
  | { action: "complete" | "revisit" }
  | { action: "answer"; checkId: string; option: number }
);
export type SentenceResult = DialogueLine & { text: string };
export type StarterWord = { reading: string; meaning: string; audio?: string; alternateReadings?: string[] };
export type StarterWordLookup = {
  id: string; text: string; readingMastered: boolean;
  details?: Pick<StarterWord, "reading" | "meaning"> & { declaredUntil?: string };
};
export type StarterDialogueLine = DialogueLine & {
  lookups?: StarterWordLookup[];
  parts?: (string | { itemId: string })[];
};
export type ChineseUsageNote = { id: string; form: string; reading: string; meaning: string; hint: string };
export type StarterPattern = { pattern: string; meaning: string };
export type LessonInfo = { id: string; title: string; number: number; optional?: true };

export type StarterStudyStep =
  | { kind: "listen"; audio: string[] }
  | {
    kind: "read"; dialogue: StarterDialogueLine[]; words: StarterWord[]; patterns: StarterPattern[];
    showLookupNotice?: boolean;
    resumeAt: "word" | "dictation" | "substitution";
  }
  | { kind: "word"; prompt: string; incorrect: boolean }
  | ({ kind: "word-result"; text: string; next: "word" | "dictation" } & StarterWord)
  | { kind: "dictation"; audio: string; incorrect: boolean }
  | ({ kind: "dictation-result" } & SentenceResult)
  | { kind: "substitution"; zh: string; incorrect: boolean; sourceSentence?: Pick<SentenceResult, "text" | "reading">; patternHint?: string }
  | ({ kind: "substitution-result"; revealed?: true } & SentenceResult)
  | { kind: "complete"; chineseUsageNotes?: ChineseUsageNote[]; lessonNotes?: string[] };

export type StarterStudyState = {
  eligible: boolean;
  total: number;
  completed: number;
  lesson: (LessonInfo & { version: number; step: StarterStudyStep }) | null;
  nextLesson: LessonInfo | null;
  optional?: { total: number; completed: number; nextLesson: LessonInfo | null };
};

type LessonVersion = { lessonId: string; version: number };
export type StarterStudyAction =
  | { action: "start" }
  | { action: "start-optional" }
  | ({ action: "advance" | "reread" | "reveal" } & LessonVersion)
  | ({ action: "lookup"; itemId: string } & LessonVersion)
  | ({ action: "answer"; answer: string; responseMs?: number } & LessonVersion);

export type StarterReviewQuestion =
  | { id: string; kind: "listen"; audio: string; options: { id: string; label: string }[] }
  | { id: string; kind: "produce" | "read"; consonantHint?: string; prompt: string; hint?: string }
  | { id: string; kind: "grammar-connection" | "grammar-production"; prompt: string; hint: string };

export type StarterReviewState = {
  due: number;
  nextDue: string | null;
  session: {
    id: string; position: number; total: number; question: StarterReviewQuestion | null;
    preview?: { id: string; cards: { text: string; reading: string; meaning: string; audio?: string }[] };
  } | null;
};

export type StarterReviewFeedback = {
  kind?: "grammar";
  wordId?: string;
  declaredUntil?: string;
  correct: boolean;
  text: string;
  reading: string;
  alternateReadings?: string[];
  meaning: string;
  nextDue: string | null;
};

export type StarterReviewResult = { state: StarterReviewState; feedback: StarterReviewFeedback | null };
export type StarterMasteryResult = { state: StarterReviewState; nextDue: string };
