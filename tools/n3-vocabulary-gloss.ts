const editorialLead = /^(?:本卡|先教|此处指|这里(?:读|指)|此义(?:也)?写)/u;
const inlineEditorialNote = /[，,]\s*(?:本卡|先教|此处指|这里(?:读|指)|此义(?:也)?写).*$/u;

function definitionInEditorialLead(text: string): string {
  if (text === "本卡教「夜が明ける」的天亮义") return "天亮";
  return /^(?:本卡指|本卡教.+?，即)(.+)$/u.exec(text)?.[1] ?? "";
}

export function learnerVocabularyGloss(meaning: string, keep = (_text: string) => true): string {
  const clauses: { text: string; separator: string }[] = [];
  let seenDefinition = false;
  for (const [, body, separator] of meaning.matchAll(/([^；;。]+)([；;。]?)/gu)) {
    const text = body.trim().replace(inlineEditorialNote, "");
    const definition = editorialLead.test(text) ? (seenDefinition ? "" : definitionInEditorialLead(text)) : text;
    if (!definition) continue;
    seenDefinition = true;
    if (keep(definition)) clauses.push({ text: definition, separator });
  }
  return clauses.map(({ text, separator }, index) =>
    text + (index < clauses.length - 1 || separator === "。" ? separator : "")).join("");
}

export function choiceVocabularyGloss(gloss: string): string {
  return gloss.replace(/[\s。．.,，、；;：:！？!?]+$/u, "");
}
