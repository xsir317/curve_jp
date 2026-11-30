"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { bindJapaneseInput } from "../web/japanese-input.ts";
import { requestApi } from "./study-types.ts";
import type { KanaReadingFocus, Question, StudyFeedback, StudyResult, StudyState } from "./study-types.ts";

const QUESTION_LABELS: Record<Question["kind"], string> = {
  learn: "新学",
  read: "认读",
  listen: "听辨",
  contrast: "辨音",
  word: "真词练习",
  exit: "平假名出口测试",
};

function AudioControls({ src, autoPlay = false, label = "播放", activeAudio }: {
  src: string;
  autoPlay?: boolean;
  label?: string;
  activeAudio?: RefObject<HTMLAudioElement | null>;
}) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const attempt = useRef(0);
  const [message, setMessage] = useState("");

  const play = useCallback(async (rate: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    const currentAttempt = ++attempt.current;
    setMessage("");
    try {
      if (activeAudio) {
        if (activeAudio.current !== audio) activeAudio.current?.pause();
        activeAudio.current = audio;
      }
      audio.pause();
      audio.currentTime = 0;
      audio.playbackRate = rate;
      await audio.play();
    } catch (error) {
      if (currentAttempt !== attempt.current || (activeAudio && activeAudio.current !== audio)) return;
      setMessage(error instanceof DOMException && error.name === "NotAllowedError"
        ? "请点播放来听录音。"
        : "这段音频暂时无法播放，请再试一次。");
    }
  }, [activeAudio]);

  useEffect(() => {
    const audio = audioRef.current;
    if (autoPlay) void play(1);
    return () => {
      attempt.current++;
      audio?.pause();
      if (activeAudio && activeAudio.current === audio) activeAudio.current = null;
    };
  }, [activeAudio, autoPlay, play, src]);

  return (
    <div className="audio-controls">
      <audio ref={audioRef} src={src} preload="auto" onError={() => setMessage("这段音频暂时无法加载。")} />
      <button className="button borderless" type="button" onClick={() => void play(1)}>{autoPlay ? "再听一次" : label}</button>
      <button className="button" type="button" aria-label={`慢速${label}`} onClick={() => void play(0.75)}>慢速</button>
      {message && <p className="audio-caption muted" role="status">{message}</p>}
    </div>
  );
}

function AnswerForm({ instruction, busy, onAnswer }: {
  instruction: string;
  busy: boolean;
  onAnswer: (answer?: string) => void;
}) {
  const form = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const preview = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!form.current || !input.current || !preview.current) return;
    return bindJapaneseInput({
      form: form.current,
      input: input.current,
      preview: preview.current,
      onSubmit: ({ raw }) => onAnswer(raw),
    });
  }, [onAnswer]);

  return (
    <form className="answer-form" ref={form} onSubmit={(event) => event.preventDefault()}>
      <label className="question-prompt" htmlFor="lesson-answer">{instruction}</label>
      <input
        className="answer-input"
        id="lesson-answer"
        ref={input}
        type="text"
        lang="ja"
        enterKeyHint="done"
        inputMode="text"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="none"
        spellCheck={false}
        readOnly={busy}
      />
      <span className="input-preview" ref={preview} lang="ja" aria-hidden="true" />
      <div className="study-actions">
        <button className="button" type="button" disabled={busy} onClick={() => onAnswer()}>不知道</button>
        <button className="button primary" type="submit" disabled={busy}>{busy ? "正在确认…" : "确认"}</button>
      </div>
    </form>
  );
}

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
      {question.audio && <p className="muted">听一遍，再跟读两遍。</p>}
      <div className="study-actions">
        <button className="button primary" type="button" disabled={busy} onClick={onNext}>{busy ? "请稍等…" : "下一个"}</button>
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
  const instruction = listening ? "键入听到的假名" : question.kind === "read" ? "键入这个假名单独读时的读音" : "键入读音";
  return (
    <>
      {listening
        ? question.audio && <AudioControls src={question.audio} autoPlay />
        : <p className={`study-glyph${question.kind === "read" ? "" : " word"}`} lang="ja">{question.prompt}</p>}
      <AnswerForm instruction={instruction} busy={busy} onAnswer={onAnswer} />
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
  const presentedAt = useRef(0);
  const lesson = state.lesson;
  const question = feedback?.question ?? lesson?.question ?? null;
  const questionId = question?.id;
  const position = feedback?.position ?? lesson?.position ?? 1;
  const exitResult = lesson?.mode === "exit" ? state.exitResult : null;

  useEffect(() => {
    presentedAt.current = performance.now();
  }, [questionId]);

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
      responseMs: Math.max(0, Math.round(performance.now() - presentedAt.current)),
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
  }, [feedback, onUpdate, position, question]);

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
              <div><dt>平均每词</dt><dd>{(exitResult.averageMs / 1000).toFixed(2)} 秒</dd></div>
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
