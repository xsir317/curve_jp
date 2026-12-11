import { Fragment } from "react";
import { hasJapaneseScript, segmentInlineJapanese, type ParsedQuestionPrompt } from "../web/question-prompt.ts";

export function InlineJapaneseText({ text }: { text: string }) {
  const segments = segmentInlineJapanese(text);
  if (segments.length === 1 && !segments[0].ja) return <>{text}</>;
  return (
    <>
      {segments.map((segment, index) => segment.ja
        ? <span lang="ja" key={index}>{segment.text}</span>
        : <Fragment key={index}>{segment.text}</Fragment>)}
    </>
  );
}

function HeroText({ text, focusChar }: { text: string; focusChar?: string }) {
  if (!focusChar || !text.includes(focusChar)) return <>{text}</>;
  const index = text.indexOf(focusChar);
  return (
    <>
      {text.slice(0, index)}
      <mark className="question-focus-char">{focusChar}</mark>
      {text.slice(index + focusChar.length)}
    </>
  );
}

export function QuestionPromptHeader({ parsed, hint, promptId }: {
  parsed: ParsedQuestionPrompt;
  hint?: string;
  promptId?: string;
}) {
  const support = [parsed.support, hint].filter(Boolean).join("\n");
  if (!parsed.hero) {
    const lines = parsed.instruction.split("\n");
    return (
      <div className="question-header" id={promptId}>
        {lines.map((line, index) => (
          <p key={index} className={hasJapaneseScript(line) ? "question-hero sentence" : "question-prompt-body"}
            lang={hasJapaneseScript(line) ? "ja" : undefined}>
            {hasJapaneseScript(line) ? line : <InlineJapaneseText text={line} />}
          </p>
        ))}
        {hint && <p className="question-support"><InlineJapaneseText text={hint} /></p>}
      </div>
    );
  }

  return (
    <div className="question-header">
      <p className={parsed.heroKind === "sentence" ? "question-hero sentence" : "question-hero"} lang="ja">
        <HeroText text={parsed.hero} focusChar={parsed.focusChar} />
      </p>
      {support && <p className="question-support"><InlineJapaneseText text={support} /></p>}
    </div>
  );
}
