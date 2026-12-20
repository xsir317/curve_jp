"use client";

import { nasalFeedback } from "../domain/japanese-input.ts";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { kanaTypingKey } from "../domain/kana-typing.ts";
import type { KanaReadingFocus, Question, SokuonFocus, StudyFeedback, StudyResult, StudyState } from "../domain/study.ts";
import { AnswerForm, AudioControls, ShortcutHint, useAnswerDuration, useStudyShortcuts } from "./exercise-controls.tsx";
import { requestApi } from "./study-api.ts";

const QUESTION_LABELS: Record<Question["kind"], string> = {
  learn: "新学",
  read: "认读",
  listen: "听辨",
  contrast: "辨音",
  word: "假名拼读",
  exit: "平假名阶段测试",
};
const KATAKANA_LABELS: Partial<typeof QUESTION_LABELS> = {
  word: "外来词拼读",
  exit: "片假名入门验证",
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

function FeedbackPanel({ feedback, raw, answerAudio, activeAudio, onContinue, note }: {
  note?: string;
  feedback: StudyFeedback;
  raw?: string;
  answerAudio?: string;
  activeAudio?: RefObject<HTMLAudioElement | null>;
  onContinue?: () => void;
}) {
  return (
    <section className={onContinue ? "panel feedback-panel" : "feedback-panel"} aria-label="作答反馈">
      <h2 className={feedback.correct ? "feedback-correct" : "feedback-incorrect"} role="status">
        {note ? "注意「ん」的读法" : feedback.correct ? "答对了" : raw ? "读音有出入" : "来看一下答案"}
      </h2>
      {note && <p role="status">{note}</p>}
      {(!feedback.correct || onContinue) && (
        <dl className="feedback-details">
          {onContinue && !feedback.correct && raw && (
            <div><dt>你的答案</dt><dd><AnswerDifference value={raw} comparedWith={feedback.answer} /></dd></div>
          )}
          <div>
            <dt>正确答案</dt>
            <dd>{raw && !feedback.correct
              ? <AnswerDifference value={feedback.answer} comparedWith={raw} />
              : <span lang="ja">{feedback.answer}</span>}</dd>
          </div>
        </dl>
      )}
      {feedback.readingFocus && <ReadingFocusPanel focus={feedback.readingFocus} activeAudio={activeAudio} />}
      {feedback.hint && !feedback.correct && !feedback.readingFocus && <p>{feedback.hint}</p>}
      {!feedback.correct && feedback.audio && feedback.audio !== answerAudio &&
        <AudioControls src={feedback.audio} activeAudio={activeAudio} autoPlay />}
      {!feedback.correct && onContinue &&
        <button className="button primary full" type="button" onClick={onContinue}>继续<ShortcutHint keys="Enter" /></button>}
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
  const inputKey = kanaTypingKey(question.prompt);
  return (
    <>
      {question.pairedKana ? (
        <dl className="kana-pair">
          <div><dt>片假名</dt><dd className="study-glyph" lang="ja">{question.prompt}</dd></div>
          <div><dt>平假名</dt><dd className="study-glyph" lang="ja">{question.pairedKana}</dd></div>
        </dl>
      ) : <p className="study-glyph" lang="ja">{question.prompt}</p>}
      {question.reading && (
        <p className="kana-reading">
          {inputKey ? <>读音 {question.reading} · 键入 <kbd>{inputKey}</kbd></> : question.reading}
        </p>
      )}
      {question.audio && <AudioControls src={question.audio} primary shortcutHint="R" activeAudio={activeAudio} />}
      {question.readingFocus && <ReadingFocusPanel focus={question.readingFocus} activeAudio={activeAudio} />}
      {(question.origin || hint) && (
        <dl className="panel origin-details">
          {question.origin && <div><dt>字源</dt><dd>{question.origin}</dd></div>}
          {hint && <div><dt>{question.pairedKana ? "认读提示" : "发音提示"}</dt><dd>{hint}</dd></div>}
        </dl>
      )}
      {question.prompt === "あ" && (
        <p className="muted">
          普通的<span lang="ja">「あ」</span>键入 <kbd>a</kbd>。字形较小的<span lang="ja">「ぁ」</span>键入 <kbd>xa</kbd> 或 <kbd>la</kbd>（开头是小写 L）。
        </p>
      )}
      {question.audio && <p className="muted">听一遍，再跟读两遍。</p>}
      <div className="study-actions">
        <button className="button primary" type="button" disabled={busy} onClick={onNext}>
          {busy ? "请稍等…" : <>下一个<ShortcutHint keys="Enter" /></>}
        </button>
      </div>
    </>
  );
}

function conceptText(parts: SokuonFocus["title"]) {
  return parts.map((part, index) => {
    if (typeof part === "string") return part;
    if ("ja" in part) return <span lang="ja" key={index}>{part.ja}</span>;
    return <kbd key={index}>{part.key}</kbd>;
  });
}

function SokuonLearnCard({ focus, busy, onNext }: { focus: SokuonFocus; busy: boolean; onNext: () => void }) {
  const activeAudio = useRef<HTMLAudioElement>(null);
  return (
    <>
      <section className="panel stack" aria-labelledby="sokuon-focus-title">
        <h2 id="sokuon-focus-title">{focus.title ? conceptText(focus.title) : "促音"}</h2>
        {focus.paragraphs?.map((paragraph, index) => <p key={index}>{conceptText(paragraph)}</p>)}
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
        <button className="button primary" type="button" disabled={busy} onClick={onNext}>
          {busy ? "请稍等…" : <>开始辨音<ShortcutHint keys="Enter" /></>}
        </button>
      </div>
    </>
  );
}

type AnswerFeedback = { result: StudyFeedback; raw?: string; kana?: string };

export function QuestionBody({ question, katakana, busy, onAnswer, feedback }: {
  question: Question;
  katakana: boolean;
  busy: boolean;
  onAnswer: (answer?: string, kana?: string) => void;
  feedback?: AnswerFeedback & { continueLabel: string; onContinue: () => void };
}) {
  const activeAudio = useRef<HTMLAudioElement>(null);
  const contrastOptions = question.kind === "contrast" && !feedback ? (question.options ?? []) : [];
  const canAdvance = question.kind === "learn" || Boolean(feedback);
  const canReplayAudio = Boolean(question.audio && !feedback) || Boolean(feedback && !feedback.result.correct && feedback.result.audio);

  useStudyShortcuts({
    enabled: !busy,
    canAdvance,
    optionCount: contrastOptions.length,
    canReplayAudio,
    onAdvance: () => {
      if (feedback) feedback.onContinue();
      else if (question.kind === "learn") onAnswer();
    },
    onChoice: (index) => {
      const option = contrastOptions[index];
      if (option !== undefined) onAnswer(option);
    },
  });

  if (question.kind === "learn") {
    if (question.sokuon) {
      return <SokuonLearnCard focus={question.sokuon} busy={busy} onNext={() => onAnswer()} />;
    }
    return <LearnCard question={question} busy={busy} onNext={() => onAnswer()} />;
  }
  if (question.kind === "contrast") {
    if (feedback) {
      return <FeedbackPanel feedback={feedback.result} raw={feedback.raw} onContinue={feedback.onContinue} />;
    }
    return (
      <>
        {question.audio && <AudioControls src={question.audio} autoPlay primary shortcutHint="R" />}
        <p className="question-prompt">听到的是哪一个？</p>
        <div className="answer-options">
          {question.options?.map((option, index) => (
            <button data-answer-option className="button" key={option} type="button" lang="ja" disabled={busy} onClick={() => onAnswer(option)}>
              {index < 4 && <ShortcutHint keys={String(index + 1)} />}
              <span>{option}</span>
            </button>
          ))}
        </div>
        <button className="button minimal" type="button" disabled={busy} onClick={() => onAnswer()}>不知道</button>
      </>
    );
  }
  const listening = question.kind === "listen";
  const questionAudio = listening ? question.audio : undefined;
  const note = feedback?.result.correct ? nasalFeedback(feedback.raw, [feedback.result.answer]) : "";
  const loanword = katakana && question.kind === "word" ? question.prompt ?? "" : "";
  const instructions = {
    listen: katakana ? "建议键入听到的片假名，也可键入罗马字" : "键入听到的假名",
    read: "键入这个假名单独读时的读音",
    word: katakana ? "键入这个外来词的读音" : "键入这些假名连起来的读音",
    exit: "键入读音",
  };
  return (
    <>
      {listening
        ? questionAudio && <AudioControls src={questionAudio} activeAudio={activeAudio} autoPlay primary shortcutHint="R" />
        : <p className={`study-glyph${question.kind === "read" ? "" : " word"}`} lang="ja">{question.prompt}</p>}
      {question.kind === "word" && question.meaning && <p className="muted">{question.meaning}</p>}
      {loanword.includes("ー") && <p className="muted"><span lang="ja">「ー」</span>把前一拍的元音延长一拍。</p>}
      {loanword.includes("ッ") && <p className="muted">小<span lang="ja">「ッ」</span>占一拍。用罗马字输入时，通常把后面的辅音键按两次。</p>}
      {/[ァィゥェォャュョヮ]/u.test(loanword) && <p className="muted">小假名和前面的字合起来读，合起来占一拍。</p>}
      <AnswerForm instruction={instructions[question.kind]} busy={busy} onAnswer={onAnswer}
        script={katakana ? "katakana" : undefined} showInputGuide={question.kind !== "exit"}
        result={feedback && {
          correct: feedback.result.correct,
          kana: note ? feedback.result.answer : feedback.kana,
          details: <FeedbackPanel feedback={feedback.result} note={note}
            raw={question.kind === "read" ? feedback.raw : feedback.kana ?? feedback.raw}
            answerAudio={questionAudio} activeAudio={activeAudio} />,
          continueLabel: feedback.continueLabel,
          onContinue: feedback.onContinue,
        }} />
    </>
  );
}

export function StudyView({ state, katakana = false, onUpdate, onExit }: {
  state: StudyState;
  katakana?: boolean;
  onUpdate: (state: StudyState) => void;
  onExit: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState<(AnswerFeedback & { question: Question; position: number }) | null>(null);
  const [mode] = useState(() => state.lesson?.mode);
  const submitting = useRef(false);
  const lesson = state.lesson;
  const question = feedback?.question ?? lesson?.question ?? null;
  const responseDuration = useAnswerDuration(question?.id);
  const position = feedback?.position ?? lesson?.position ?? 1;
  const exitResult = mode === "exit" ? state.exitResult : null;
  const exitLabel = katakana ? "入门验证结果" : "阶段测试结果";
  const offerStarterChoice = !katakana && exitResult?.passed && state.starterEnabled && state.kanaBudget?.exhausted;
  const title = question ? question.reviewPreview ? "复习" : (katakana && KATAKANA_LABELS[question.kind]) || QUESTION_LABELS[question.kind]
    : exitResult ? exitLabel : "学习小结";
  const continueLabel = lesson?.question ? "下一题" : mode === "exit" ? "查看结果" : "查看小结";

  useEffect(() => {
    if (feedback?.question.kind !== "contrast" || !feedback.result.correct) return;
    const timer = setTimeout(() => setFeedback(null), 1000);
    return () => clearTimeout(timer);
  }, [feedback]);

  const submitAnswer = useCallback((answer?: string, kana?: string) => {
    if (submitting.current || feedback || !question) return;
    submitting.current = true;
    setPending(true);
    setError("");
    void requestApi<StudyResult>(katakana ? "/katakana" : "/study", {
      action: "answer",
      questionId: question.id,
      answer,
      responseMs: responseDuration(),
    }).then((response) => {
      if (response.feedback) {
        setFeedback({ question, position, result: response.feedback, raw: answer?.trim(), kana });
      }
      onUpdate(response.state);
    }).catch((cause: Error) => {
      setError(cause.message);
    }).finally(() => {
      submitting.current = false;
      setPending(false);
    });
  }, [feedback, katakana, onUpdate, position, question, responseDuration]);

  return (
    <div className="app-shell">
      <header className="study-top">
        <button className="button minimal" type="button" disabled={pending} onClick={onExit}>退出</button>
        <h1>{title}</h1>
        {question?.kind === "exit" && <span className="muted">{position} / {lesson?.total ?? exitResult?.total}</span>}
      </header>
      <main className="study-main">
        {question ? (
          <section className="exercise" key={question.id}>
            {question.kind === "exit" && position === 1 && <p className="muted">20 题答对 18 题即可通过。</p>}
            <QuestionBody question={question} katakana={katakana} busy={pending} onAnswer={submitAnswer}
              feedback={feedback ? { ...feedback, continueLabel, onContinue: () => setFeedback(null) } : undefined} />
            {error && <p className="error-message" role="alert">{error}</p>}
          </section>
        ) : exitResult ? (
          <section className="panel stack">
            <h2>{exitResult.passed ? "已通过" : "本次未通过"}{katakana ? "片假名入门验证" : "阶段测试"}</h2>
            <dl className="metric-grid">
              <div><dt>读对</dt><dd>{exitResult.correct} / {exitResult.total}</dd></div>
            </dl>
            <button className="button primary full" type="button" onClick={onExit}>{offerStarterChoice ? "今天先到这里" : katakana ? "返回片假名" : "返回今日"}</button>
            {offerStarterChoice && <Link className="button full" href="/starter">去开始第 1 课</Link>}
          </section>
        ) : (
          <section className="panel stack">
            <h2>这一节已完成</h2>
            <p className="muted">作答已保存。可以在进度页查看认读和听辨的掌握量。</p>
            <button className="button primary full" type="button" onClick={onExit}>{katakana ? "返回片假名" : "返回今日"}</button>
            <Link className="button full" href="/media">看看日语影视推荐</Link>
          </section>
        )}
      </main>
    </div>
  );
}
