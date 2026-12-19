import { InlineJapaneseText } from "./question-prompt-view.tsx";

export function TargetHint({ review }: { review: boolean }) {
  return <p className="field-note">{review ? "请回忆本题要复习的词汇或语法。" : "请用本课所学的词汇或语法作答。"}</p>;
}

export const targetMiss = "你的作答与本题目标表达不一致。其他说法也可能成立。";

export function AnswerMessage({ target, feedback, revealed }: {
  target?: boolean;
  feedback: { correct: boolean; message: string };
  revealed: boolean;
}) {
  if (target && !feedback.correct) {
    return <>
      <p>{targetMiss}{!revealed && "请再试一次。"}</p>
      {revealed && <p><InlineJapaneseText text={feedback.message} /></p>}
    </>;
  }
  return <p className={feedback.correct ? "feedback-correct" : "feedback-incorrect"}>
    <InlineJapaneseText text={feedback.message} />
  </p>;
}
