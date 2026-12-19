// A full answer is evidence for the target only if the rest is printed kana.
// Never derive an answer by concatenating arbitrary text following a kanji.
export function wholeReadingFor(glyph: string, reading: string, context: string,
  examples: readonly { form: string; reading: string }[]) {
  if (!/^\p{Script=Han}$/u.test(glyph) || context.split(glyph).length !== 2) return;
  return examples.find(({ form, reading: full }) => {
    const suffix = form.slice(glyph.length);
    return form.startsWith(glyph) && /^[ぁ-ゖ]+$/u.test(suffix) && full === reading + suffix &&
      context.includes(form) && !/^[ぁ-ゖ]/u.test(context.split(form)[1]);
  })?.reading;
}

export function readingFeedback({ accepted, wholeReading }: { accepted: string[]; wholeReading?: string }) {
  return wholeReading ? `答对了。目标字读「${accepted[0]}」，整词读「${wholeReading}」。` : "答对了。";
}
