export type ParsedQuestionPrompt = {
  hero?: string;
  heroKind?: "word" | "sentence";
  focusChar?: string;
  instruction: string;
  support?: string;
};

export type InlineSegment = { text: string; ja: boolean };

const JAPANESE_SCRIPT = /[\u3040-\u30ff々ー]/u;

export function hasJapaneseScript(text: string): boolean {
  return JAPANESE_SCRIPT.test(text);
}

export function segmentInlineJapanese(text: string): InlineSegment[] {
  const segments: InlineSegment[] = [];
  const pattern = /([「【])([^「」【】]+)([」】])/gu;
  let lastIndex = 0;
  for (const match of text.matchAll(pattern)) {
    const start = match.index ?? 0;
    const [, open, inner, close] = match;
    const isJapanese = JAPANESE_SCRIPT.test(inner) || open === "【";
    if (!isJapanese) continue;
    const before = text.slice(lastIndex, start) + open;
    if (before) segments.push({ text: before, ja: false });
    segments.push({ text: inner, ja: true });
    lastIndex = start + match[0].length - close.length;
  }
  const tail = text.slice(lastIndex);
  if (tail) segments.push({ text: tail, ja: false });
  return segments.length ? segments : [{ text, ja: false }];
}

export function parseQuestionPrompt(prompt: string): ParsedQuestionPrompt {
  const lines = prompt.split("\n").map((line) => line.trim()).filter(Boolean);
  const first = lines[0] ?? "";
  const rest = lines.slice(1).join("\n") || undefined;

  const wordReading = first.match(/^「([^」]+)」的假名读音是什么[？?]$/u)
    ?? first.match(/^写出「([^」]+)」的假名读音[。.]?$/u);
  if (wordReading) {
    return {
      hero: wordReading[1],
      heroKind: "word",
      instruction: "键入假名读音",
      ...(rest && { support: rest }),
    };
  }

  const kanjiInWord = first.match(/^「([^」]+)」中的「([^」]+)」(?:读什么|怎么读)[？?]/u);
  if (kanjiInWord) {
    return {
      hero: kanjiInWord[1],
      heroKind: "word",
      focusChar: kanjiInWord[2],
      instruction: `只填写「${kanjiInWord[2]}」在本词中的假名读音`,
      ...(rest && { support: rest }),
    };
  }

  const contextReading = first.match(/^「([^」]+)」中这一词怎么读[？?]请写出「([^」]+)」的假名[。.]?$/u);
  if (contextReading) {
    return {
      hero: contextReading[1],
      heroKind: "sentence",
      focusChar: contextReading[2],
      instruction: `写出「${contextReading[2]}」在这句话中的假名读音`,
      ...(rest && { support: rest }),
    };
  }

  const meaningChoice = first.match(/^「([^」]+)」(?:是什么意思|表示什么)[？?]$/u);
  if (meaningChoice) {
    return {
      hero: meaningChoice[1],
      heroKind: "word",
      instruction: "选择对应的意思",
      ...(rest && { support: rest }),
    };
  }

  if (lines.length === 3 && lines[0].startsWith("根据译文") && (JAPANESE_SCRIPT.test(lines[2]) || lines[2].includes("＿＿"))) {
    return {
      hero: lines[2],
      heroKind: "sentence",
      instruction: lines[0].replace(/[。.]$/u, ""),
      support: lines[1],
    };
  }

  if (lines.length >= 2) {
    const japaneseLineIndex = lines.findIndex((line, index) => index > 0 && JAPANESE_SCRIPT.test(line));
    if (japaneseLineIndex > 0 && lines.length <= 3) {
      const supportLines = lines.filter((_, index) => index !== 0 && index !== japaneseLineIndex);
      return {
        hero: lines[japaneseLineIndex],
        heroKind: lines[japaneseLineIndex].length > 10 ? "sentence" : "word",
        instruction: first,
        ...(supportLines.length > 0 && { support: supportLines.join("\n") }),
      };
    }
  }

  return { instruction: prompt };
}
