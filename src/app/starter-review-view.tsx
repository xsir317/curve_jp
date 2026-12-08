"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { StarterMasteryResult, StarterReviewFeedback, StarterReviewQuestion, StarterReviewResult, StarterReviewState, WordPracticeDimension } from "../domain/study.ts";
import { AnswerForm, AudioControls, useAnswerDuration } from "./exercise-controls.tsx";
import { OutsideInputReminder } from "./outside-input-reminder.tsx";
import { StarterConceptLinks, starterConceptsHref } from "./starter-concepts-view.tsx";
import { StarterWordMastery } from "./starter-word-mastery.tsx";
import { requestApi } from "./study-api.ts";
import styles from "./starter-view.module.css";

const endpoint = "/starter-review";
const questionLabels = {
  listen: "听音辨义",
  produce: "看中文写日语",
  read: "读音",
  "grammar-connection": "语法接续",
  "grammar-production": "语法产出",
} as const;
const answerInstructions = {
  read: "用假名或罗马字写出这个词的读音",
  produce: "写出对应的日语词，可用汉字、假名或罗马字",
  "grammar-connection": "写出变形结果，可用汉字、假名或罗马字",
  "grammar-production": "按提示写出完整的日语句子，可用汉字、假名或罗马字",
} as const;
const reviewTime = new Intl.DateTimeFormat("zh-CN", {
  month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", timeZone: "Asia/Shanghai",
});

type Action = { action: "start"; focus?: WordPracticeDimension; grouped: true } | { action: "continue-preview"; previewId: string } |
  { action: "answer"; questionId: string; answer: string; responseMs: number };

function NextReview({ nextDue, spotCheck = false }: { nextDue: string | null; spotCheck?: boolean }) {
  return nextDue && (
    <p className="muted">{spotCheck ? "下次抽查" : "下次复习"} <time dateTime={nextDue}>{reviewTime.format(new Date(nextDue))}</time></p>
  );
}

function ReviewPrompt({ question, busy, onAnswer }: {
  question: StarterReviewQuestion;
  busy: boolean;
  onAnswer: (value?: string) => void;
}) {
  if (question.kind === "listen") {
    return (
      <>
        <AudioControls src={question.audio} label="播放单词" autoPlay />
        <p id="starter-review-listen-instruction" className="question-prompt">听录音，选择对应的中文意思。</p>
        <div className="stack" role="group" aria-labelledby="starter-review-listen-instruction">
          {question.options.map(({ id, label }) => (
            <button key={id} className="button full" type="button" disabled={busy} onClick={() => onAnswer(id)}>{label}</button>
          ))}
        </div>
        <button className="button minimal" type="button" disabled={busy} onClick={() => onAnswer()}>不知道</button>
      </>
    );
  }

  const japanesePrompt = question.kind === "read" || question.kind === "grammar-connection";
  return (
    <>
      {japanesePrompt
        ? <p className={styles.sentence} lang="ja">{question.prompt}</p>
        : <p className={styles.chinesePrompt}>{question.prompt}</p>}
      {question.hint && <p className="muted">{question.kind === "read" ? `这里指「${question.hint}」` : question.hint}</p>}
      <AnswerForm instruction={answerInstructions[question.kind]} busy={busy} onAnswer={onAnswer} />
    </>
  );
}

function ReviewAnswer({ feedback }: { feedback: StarterReviewFeedback }) {
  const grammar = feedback.kind === "grammar";
  return (
    <>
      <dl className={styles.result}>
        <div><dt>{grammar ? "示例答案" : "写法"}</dt><dd className={styles.sentence} lang="ja">{feedback.text}</dd></div>
        <div><dt>读音</dt><dd lang="ja">{[feedback.reading, ...(feedback.alternateReadings ?? [])].join("／")}</dd></div>
        <div><dt>{grammar ? "用法" : "词义"}</dt><dd>{feedback.meaning}</dd></div>
      </dl>
      <NextReview nextDue={feedback.nextDue} spotCheck={Boolean(feedback.declaredUntil)} />
    </>
  );
}

export function StarterReviewView({ focus }: { focus?: WordPracticeDimension }) {
  const [state, setState] = useState<StarterReviewState | null>(null);
  const [graded, setGraded] = useState<StarterReviewResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loadVersion, setLoadVersion] = useState(0);
  const submitting = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    const load = focus
      ? requestApi<StarterReviewResult>(endpoint, { action: "start", focus, grouped: true }, controller.signal).then(({ state }) => state)
      : requestApi<StarterReviewState>(endpoint, undefined, controller.signal);
    void load.then((value) => { if (!controller.signal.aborted) setState(value); })
      .catch((cause: Error) => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [focus, loadVersion]);

  const submit = useCallback((action: Action) => {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    void requestApi<StarterReviewResult>(endpoint, action)
      .then((result) => {
        if (result.feedback) setGraded(result);
        else setState(result.state);
      })
      .catch((cause: Error) => setError(cause.message))
      .finally(() => {
        submitting.current = false;
        setBusy(false);
      });
  }, []);

  const session = state?.session;
  const preview = session?.preview;
  const question = preview ? null : session?.question;
  const questionId = question?.id;
  const feedback = graded?.feedback;
  const sectionKey = feedback ? "feedback" : preview?.id ?? questionId ?? (state ? "schedule" : null);
  const responseDuration = useAnswerDuration(questionId);
  const answer = useCallback((value = "") => {
    if (questionId) submit({ action: "answer", questionId, answer: value, responseMs: responseDuration() });
  }, [questionId, responseDuration, submit]);

  useEffect(() => {
    if (sectionKey) {
      window.scrollTo(0, 0);
      heading.current?.focus({ preventScroll: true });
    }
  }, [sectionKey]);

  function reload() {
    setState(null);
    setGraded(null);
    setError("");
    setLoadVersion((version) => version + 1);
  }

  function proceed() {
    if (!graded) return;
    setState(graded.state);
    setGraded(null);
  }

  function updateMastery({ nextDue, state: updated }: StarterMasteryResult) {
    setGraded((previous) => previous?.feedback ? {
      state: updated, feedback: { ...previous.feedback, nextDue, declaredUntil: nextDue },
    } : previous);
    setState(updated);
  }

  return (
    <div className="app-shell">
      <header className={`study-top ${styles.top}`}>
        <Link className="button minimal" href="/starter">返回起步课</Link>
        <h1>起步课复习</h1>
        {session && question && <span className="muted">第 {session.position} / {session.total} 题</span>}
      </header>
      <main className={`study-main ${styles.main}`}>
        {error && (
          <div className="panel stack">
            <p className="error-message" role="alert">{error}</p>
            <button className="button" type="button" disabled={busy} onClick={reload}>重新加载复习</button>
          </div>
        )}
        {!state && !error && <p className="muted" role="status">正在加载复习…</p>}
        {feedback && (
          <section className={`panel stack ${styles.centered}`} aria-labelledby="starter-review-heading">
            <h2 ref={heading} id="starter-review-heading" tabIndex={-1}
              className={feedback.correct ? "feedback-correct" : "feedback-incorrect"}>
              {feedback.correct ? "答对了" : "这次没有答对"}
            </h2>
            <ReviewAnswer feedback={feedback} />
            {feedback.wordId && <StarterWordMastery key={feedback.wordId} wordId={feedback.wordId}
              declaredUntil={feedback.declaredUntil} onDeclared={updateMastery} />}
            <StarterConceptLinks key={questionId} revisitOnly={!feedback.correct} />
            <button className="button primary full" type="button" onClick={proceed}>
              {graded?.state.session?.preview ? "下一组" : graded?.state.session?.question ? "下一题" : "完成本轮"}
            </button>
          </section>
        )}
        {!feedback && preview && (
          <section className="panel stack" aria-labelledby="starter-review-heading" aria-busy={busy}>
            <h2 ref={heading} id="starter-review-heading" tabIndex={-1}>复习回顾</h2>
            <ul className={styles.examples}>
              {preview.cards.map(({ text, reading, meaning, audio }, index) => (
                <li key={index}>
                  <p className={styles.sentence} lang="ja">{text}</p>
                  {reading !== text && <p lang="ja">{reading}</p>}
                  <p>{meaning}</p>
                  {audio && <AudioControls src={audio} label="播放读音" />}
                </li>
              ))}
            </ul>
            <button className="button primary full" type="button" disabled={busy}
              onClick={() => submit({ action: "continue-preview", previewId: preview.id })}>开始练习</button>
          </section>
        )}
        {!feedback && question && (
          <section className="panel stack" aria-labelledby="starter-review-heading" aria-busy={busy}>
            <h2 ref={heading} id="starter-review-heading" tabIndex={-1}>{questionLabels[question.kind]}</h2>
            <ReviewPrompt key={question.id} question={question} busy={busy} onAnswer={answer} />
          </section>
        )}
        {state && !question && !feedback && !preview && (
          <section className="panel stack" aria-labelledby="starter-review-heading">
            <h2 ref={heading} id="starter-review-heading" tabIndex={-1}>
              {session ? "本轮复习完成" : state.due > 0 ? `待复习 ${state.due} 项` : "暂无待复习内容"}
            </h2>
            {state.due > 0 ? (
              <button className="button primary full" type="button" disabled={busy} onClick={() => submit({ action: "start", grouped: true })}>
                {busy ? "正在准备…" : session ? `继续复习（${state.due} 项）` : "开始复习"}
              </button>
            ) : <NextReview nextDue={state.nextDue} />}
            {session && <OutsideInputReminder />}
            <Link className="button full" href={starterConceptsHref}>起步概念手册</Link>
            <Link className="button full" href="/">返回今日</Link>
          </section>
        )}
      </main>
    </div>
  );
}
