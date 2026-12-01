import type { KanaConceptLesson } from "../domain/content.ts";
import type { LearningActivity, LearningActivityDay } from "../server/learning-activity.ts";
import type { N5Progress } from "../server/n5-progress.ts";

export type Profile = {
  goals: string[];
  minutes: number;
  domains: string[];
  showLearningActivity: boolean;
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
  prompt?: string;
  reading?: string;
  audio?: string;
  options?: string[];
  origin?: string;
  hint?: string;
  readingFocus?: KanaReadingFocus;
  sokuon?: SokuonFocus;
};

export type StudyState = {
  day: string;
  starterEnabled: boolean;
  due: number;
  newItems: number;
  dailyCompleted: boolean;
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

export type TodayActivityResult = { today: LearningActivityDay };
export type LearningPhases = {
  kana: Pick<StudyState["progress"], "total" | "recognitionVerified" | "listeningVerified" | "levelReady" | "exitPassed">;
  starter: { eligible: boolean; completed: number; total: number } | null;
};
export type LearningOverviewResult = { activity: LearningActivity; n5: N5Progress; phases: LearningPhases };

export async function requestApi<Result>(
  path: string,
  data?: object,
  signal?: AbortSignal,
): Promise<Result> {
  let response: Response;
  try {
    response = await fetch(path, data === undefined
      ? { cache: "no-store", signal }
      : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data), signal });
  } catch (cause) {
    if (signal?.aborted) throw cause;
    throw new Error("连接失败。请检查网络后再试一次。", { cause });
  }

  const result: unknown = await response.json().catch(() => null);
  if (!response.ok || result === null) {
    const error = result && typeof result === "object" && "error" in result ? result.error : null;
    throw new Error(typeof error === "string" ? error : "服务暂时无法响应，请稍后再试。");
  }
  return result as Result;
}
