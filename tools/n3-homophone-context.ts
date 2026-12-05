import homophoneContexts from "../content/n3/homophone-contexts.json" with { type: "json" };

export const n3HomophoneContextSource = "content/n3/homophone-contexts.json";

const contexts: Partial<Record<string, { word: string; reading: string; context: string }>> = homophoneContexts;

export function n3MeaningPrompt(questionId: string, word: string, reading: string): string {
  const entry = contexts[questionId];
  if (!entry) return `「${reading}」在本课学的是哪一个意思？`;

  if (entry.word !== word || entry.reading !== reading) {
    throw new Error(`N3 同音语境 ${questionId} 与词卡「${word}（${reading}）」不符。`);
  }
  return `${entry.context}\n文中的【${reading}】是什么意思？`;
}
