"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { AnswerForm, AudioControls, useAnswerDuration } from "./exercise-controls.tsx";
import { requestApi } from "./study-types.ts";
import type { KanaReadingFocus, Question, SokuonFocus, StudyFeedback, StudyResult, StudyState } from "./study-types.ts";

const QUESTION_LABELS: Record<Question["kind"], string> = {
  learn: "新学",
  read: "认读",
  listen: "听辨",
  contrast: "辨音",
  word: "假名拼读",
  exit: "平假名出口测试",
};

function AnswerDifference({ value, comparedWith }: { value: string; comparedWith: string }) {
  const letters = Array.from(value);
  const other = Array.from(comparedWith);
  let firstDifference = 0;
  while (firstDifference < letters.length && firstDifference < other.length
    && letters[firstDifference] === other[firstDifference]) firstDifference++;

  let lastDifference = letters.length;
  let otherEnd = other.length;
  while (lastDifference > firstDifference && otherEnd > firstDifference
    && letters[lastDifference - 1] === other[otherEnd - 1]) {
    lastDifference--;
    otherEnd--;
  }

  return (
    <span lang="ja">
      {letters.slice(0, firstDifference).join("")}
      {lastDifference > firstDifference && <mark className="feedback-difference">{letters.slice(firstDifference, lastDifference).join("")}</mark>}
      {letters.slice(lastDifference).join("")}
    </span>
  );
}

function ReadingFocusPanel({ focus, activeAudio }: { focus: KanaReadingFocus; activeAudio?: RefObject<HTMLAudioElement | null> }) {
  const { word, example } = focus;
  return (
    <section className="panel stack" aria-label={`「${focus.kana}」的重点读音`}>
      <h2>重点读音</h2>
      <dl className="origin-details">
        <div>
          <dt>单独读</dt>
          <dd><strong>{focus.isolatedReading}</strong>。例如 <span lang="ja">{word.kana}</span>（{word.romaji}，{word.meaning}）。</dd>
        </div>
        <div>
          <dt>作助词</dt>
          <dd><strong>{focus.particleReading}</strong>。{focus.role}</dd>
        </div>
        {example && (
          <div>
            <dt>例句</dt>
            <dd><span lang="ja">{example.kana}</span><br />{example.romaji}<br />{example.meaning}</dd>
          </div>
        )}
      </dl>
      {example?.audio && <AudioControls src={example.audio} label="播放例句" activeAudio={activeAudio} />}
      {focus.reminder && <p>{focus.reminder}</p>}
    </section>
  );
}

function FeedbackPanel({ feedback, raw, onContinue }: {
  feedback: StudyFeedback;
  raw?: string;
  onContinue: () => void;
}) {
  return (
    <section className="panel feedback-panel" aria-label="作答反馈">
      <h2 className={feedback.correct ? "feedback-correct" : "feedback-incorrect"} role="status">
        {feedback.correct ? "答对了" : raw ? "读音有出入" : "来看一下答案"}
      </h2>
      <dl className="feedback-details">
        {!feedback.correct && raw && (
          <div><dt>你的答案</dt><dd><AnswerDifference value={raw} comparedWith={feedback.answer} /></dd></div>
        )}
        <div>
          <dt>正确答案</dt>
          <dd>{raw && !feedback.correct
            ? <AnswerDifference value={feedback.answer} comparedWith={raw} />
            : <span lang="ja">{feedback.answer}</span>}</dd>
        </div>
      </dl>
      {feedback.readingFocus && <ReadingFocusPanel focus={feedback.readingFocus} />}
      {feedback.hint && !feedback.correct && !feedback.readingFocus && <p>{feedback.hint}</p>}
      {!feedback.correct && feedback.audio && <AudioControls src={feedback.audio} autoPlay />}
      {!feedback.correct && <button className="button primary full" type="button" onClick={onContinue}>继续</button>}
    </section>
  );
}

function LearnCard({ question, busy, onNext }: {
  question: Question;
  busy: boolean;
  onNext: () => void;
}) {
  const activeAudio = useRef<HTMLAudioElement>(null);
  const hint = question.readingFocus ? undefined : question.hint;
  return (
    <>
      <p className="study-glyph" lang="ja">{question.prompt}</p>
      {question.reading && <p className="kana-reading">{question.reading}</p>}
      {question.audio && <AudioControls src={question.audio} activeAudio={activeAudio} />}
      {question.readingFocus && <ReadingFocusPanel focus={question.readingFocus} activeAudio={activeAudio} />}
      {(question.origin || hint) && (
        <dl className="panel origin-details">
          {question.origin && <div><dt>字源</dt><dd>{question.origin}</dd></div>}
          {hint && <div><dt>发音提示</dt><dd>{hint}</dd></div>}
        </dl>
      )}
      {question.prompt === "あ" && (
        <p className="muted">
          普通的<span lang="ja">「あ」</span>键入 <kbd>a</kbd>。字形较小的<span lang="ja">「ぁ」</span>键入 <kbd>xa</kbd> 或 <kbd>la</kbd>（开头是小写 L）。
        </p>
      )}
      {question.audio && <p className="muted">听一遍，再跟读两遍。</p>}
      <div className="study-actions">
        <button className="button primary" type="button" disabled={busy} onClick={onNext}>{busy ? "请稍等…" : "下一个"}</button>
      </div>
    </>
  );
}

function SokuonLearnCard({ focus, busy, onNext }: { focus: SokuonFocus; busy: boolean; onNext: () => void }) {
  const activeAudio = useRef<HTMLAudioElement>(null);
  return (
    <>
      <section className="panel stack" aria-labelledby="sokuon-focus-title">
        <h2 id="sokuon-focus-title">促音 <span lang="ja">っ／ッ</span></h2>
        <p>
          小<span lang="ja">「っ」</span>占一拍，片假名写成<span lang="ja">「ッ」</span>。
          大<span lang="ja">「つ」</span>读作 tsu。
        </p>
        <p>
          读<span lang="ja">「さっか」</span>时，读完<span lang="ja">「さ」</span>，摆好发 k 的口形，
          保持一拍再发<span lang="ja">「か」</span>。小<span lang="ja">「っ」</span>在
          <span lang="ja">「さ」</span>行前时，下一拍开头的摩擦声要拉长。
        </p>
        <p>
          输入<span lang="ja">「さっか」</span>时键入 <kbd>sakka</kbd>，把 <kbd>k</kbd> 打两次。
          单独输入小<span lang="ja">「っ」</span>时，用 <kbd>xtu</kbd> 或 <kbd>ltu</kbd>。
        </p>
        <p>先分别听两个词。跟着录音数一数，各有几拍？</p>
        <dl className="origin-details">
          {focus.examples.map((example) => {
            const morae = example.kana.match(/.[ぁぃぅぇぉゃゅょゎ]?/gu) ?? [example.kana];
            return (
              <div key={example.kana}>
                <dt lang="ja">{example.text}</dt>
                <dd>
                  <span lang="ja">{morae.join("・")}</span>（{morae.length} 拍，{example.meaning}）
                  <AudioControls src={example.audio} label={`播放 ${example.kana}`} activeAudio={activeAudio} />
                </dd>
              </div>
            );
          })}
        </dl>
      </section>
      <div className="study-actions">
        <button className="button primary" type="button" disabled={busy} onClick={onNext}>{busy ? "请稍等…" : "开始辨音"}</button>
      </div>
    </>
  );
}

function QuestionBody({ question, busy, onAnswer }: {
  question: Question;
  busy: boolean;
  onAnswer: (answer?: string) => void;
}) {
  if (question.kind === "learn") {
    if (question.sokuon) {
      return <SokuonLearnCard focus={question.sokuon} busy={busy} onNext={() => onAnswer()} />;
    }
    return <LearnCard question={question} busy={busy} onNext={() => onAnswer()} />;
  }
  if (question.kind === "contrast") {
    return (
      <>
        {question.audio && <AudioControls src={question.audio} autoPlay />}
        <p className="question-prompt">听到的是哪一个？</p>
        <div className="answer-options">
          {question.options?.map((option) => (
            <button className="button" key={option} type="button" lang="ja" disabled={busy} onClick={() => onAnswer(option)}>{option}</button>
          ))}
        </div>
        <button className="button minimal" type="button" disabled={busy} onClick={() => onAnswer()}>不知道</button>
      </>
    );
  }
  const listening = question.kind === "listen";
  const instructions = {
    listen: "键入听到的假名",
    read: "键入这个假名单独读时的读音",
    word: "键入这些假名连起来的读音",
    exit: "键入读音",
  };
  return (
    <>
      {listening
        ? question.audio && <AudioControls src={question.audio} autoPlay />
        : <p className={`study-glyph${question.kind === "read" ? "" : " word"}`} lang="ja">{question.prompt}</p>}
      <AnswerForm instruction={instructions[question.kind]} busy={busy} onAnswer={onAnswer}
        showInputGuide={question.kind !== "exit"} />
    </>
  );
}

export function StudyView({ state, onUpdate, onExit }: {
  state: StudyState;
  onUpdate: (state: StudyState) => void;
  onExit: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState<{ question: Question; position: number; result: StudyFeedback; raw?: string } | null>(null);
  const submitting = useRef(false);
  const lesson = state.lesson;
  const question = feedback?.question ?? lesson?.question ?? null;
  const responseDuration = useAnswerDuration(question?.id);
  const position = feedback?.position ?? lesson?.position ?? 1;
  const exitResult = lesson?.mode === "exit" ? state.exitResult : null;

  useEffect(() => {
    if (!feedback?.result.correct) return;
    const timer = setTimeout(() => setFeedback(null), 1000);
    return () => clearTimeout(timer);
  }, [feedback]);

  const submitAnswer = useCallback((answer?: string) => {
    if (submitting.current || feedback || !question) return;
    submitting.current = true;
    setPending(true);
    setError("");
    void requestApi<StudyResult>("/api/study", {
      action: "answer",
      questionId: question.id,
      answer,
      responseMs: responseDuration(),
    }).then((response) => {
      if (response.feedback) {
        setFeedback({ question, position, result: response.feedback, raw: answer?.trim() });
      }
      onUpdate(response.state);
    }).catch((cause: Error) => {
      setError(cause.message);
    }).finally(() => {
      submitting.current = false;
      setPending(false);
    });
  }, [feedback, onUpdate, position, question, responseDuration]);

  return (
    <div className="app-shell">
      <header className="study-top">
        <button className="button minimal" type="button" disabled={pending} onClick={onExit}>退出</button>
        <h1>{question ? QUESTION_LABELS[question.kind] : exitResult ? "出口测试结果" : "学习小结"}</h1>
        {question?.kind === "exit" && lesson && <span className="muted">{position} / {lesson.total}</span>}
      </header>
      <main className="study-main">
        {question ? (
          <section className="exercise" key={question.id}>
            {question.kind === "exit" && position === 1 && <p className="muted">20 题答对 18 题即可通过。</p>}
            {feedback
              ? <FeedbackPanel feedback={feedback.result} raw={feedback.raw} onContinue={() => setFeedback(null)} />
              : <QuestionBody question={question} busy={pending} onAnswer={submitAnswer} />}
            {error && <p className="error-message" role="alert">{error}</p>}
          </section>
        ) : exitResult ? (
          <section className="panel stack">
            <h2>{exitResult.passed ? "已通过出口测试" : "本次未通过出口测试"}</h2>
            <dl className="metric-grid">
              <div><dt>读对</dt><dd>{exitResult.correct} / {exitResult.total}</dd></div>
            </dl>
            <button className="button primary full" type="button" onClick={onExit}>返回今日</button>
          </section>
        ) : (
          <section className="panel stack">
            <h2>这一节已完成</h2>
            <p className="muted">作答已保存。可以在进度页查看认读和听辨的掌握量。</p>
            <button className="button primary full" type="button" onClick={onExit}>返回今日</button>
          </section>
        )}
      </main>
    </div>
  );
}
