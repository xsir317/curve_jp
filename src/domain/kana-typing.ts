const typingKeys = new Map([
  ["じ", "ji"], ["ジ", "ji"], ["ぢ", "di"], ["ヂ", "di"],
  ["ず", "zu"], ["ズ", "zu"], ["づ", "du"], ["ヅ", "du"],
  ["を", "wo"], ["ヲ", "wo"],
]);

export function kanaTypingKey(form?: string): string | undefined {
  return form === undefined ? undefined : typingKeys.get(form);
}
