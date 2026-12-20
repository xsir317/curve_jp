"use client";

import { nasalFeedback } from "../domain/japanese-input.ts";
import { TargetHint, targetMiss } from "./target-expression.tsx";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import type { StarterMasteryResult, StarterReviewFeedback, StarterReviewQuestion, StarterReviewResult, StarterReviewState, WordPracticeDimension } from "../domain/study.ts";
import { AnswerForm, AudioControls, ShortcutHint, useAnswerDuration, useStudyShortcuts } from "./exercise-controls.tsx";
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
        <AudioControls src={question.audio} label="播放单词" autoPlay primary shortcutHint="R" />
        <p id="starter-review-listen-instruction" className="question-prompt">听录音，选择对应的中文意思。</p>
        <div className="stack" role="group" aria-labelledby="starter-review-listen-instruction">
          {question.options.map(({ id, label }, index) => (
            <button data-answer-option key={id} className="button full choice-button" type="button" disabled={busy} onClick={() => onAnswer(id)}>
              {index < 4 && <ShortcutHint keys={String(index + 1)} />}
              <span>{label}</span>
            </button>
          ))}
        </div>
        <div className="study-actions">
          <button className="button minimal" type="button" disabled={busy} onClick={() => onAnswer()}>不知道</button>
        </div>
      </>
    );
  }

  return (
    <>
      <ReviewQuestionSummary question={question} />
      {(question.kind === "produce" || question.kind === "grammar-production") && <TargetHint review />}
      <AnswerForm consonantHint={question.kind === "produce" ? question.consonantHint : undefined}
        instruction={answerInstructions[question.kind]} busy={busy} onAnswer={onAnswer} />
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

function ReviewQuestionSummary({ question }: { question: StarterReviewQuestion }) {
  if (question.kind === "listen") {
    return <AudioControls src={question.audio} label="重听原音" primary shortcutHint="R" />;
  }
  const japanesePrompt = question.kind === "read" || question.kind === "grammar-connection";
  return (
    <div className="question-header">
      {japanesePrompt
        ? <p className="question-hero" lang="ja">{question.prompt}</p>
        : <p className={styles.chinesePrompt}>{question.prompt}</p>}
      {question.hint && <p className="question-support">{question.kind === "read" ? `这里指「${question.hint}」` : question.hint}</p>}
    </div>
  );
}

export function StarterReviewFeedbackPanel({
  headingRef, question, submittedAnswer, feedback, continueLabel, onProceed, onDeclared,
}: {
  headingRef: RefObject<HTMLHeadingElement | null>;
  question?: StarterReviewQuestion;
  submittedAnswer?: string;
  feedback: StarterReviewFeedback;
  continueLabel: string;
  onProceed: () => void;
  onDeclared: (result: StarterMasteryResult) => void;
}) {
  const note = feedback.correct && question?.kind !== "listen"
    ? nasalFeedback(submittedAnswer, [feedback.reading, ...(feedback.alternateReadings ?? [])]) : "";
  const missedTarget = !feedback.correct && (question?.kind === "produce" || question?.kind === "grammar-production");
  const answerText = question?.kind === "listen"
    ? (question.options.find(({ id }) => id === submittedAnswer)?.label ?? submittedAnswer)
    : submittedAnswer;
  return (
    <>
      <section className="panel stack" aria-labelledby="starter-review-heading">
        {question && <div className="card-meta"><span>{questionLabels[question.kind]}</span></div>}
        {question && <ReviewQuestionSummary question={question} />}
        {answerText !== undefined && (
          <dl className="submitted-answer">
            <div>
              <dt>你的作答</dt>
              <dd lang={question && question.kind !== "listen" ? "ja" : undefined}>{answerText || "（未作答）"}</dd>
            </div>
          </dl>
        )}
        <h2 ref={headingRef} id="starter-review-heading" tabIndex={-1}
          className={feedback.correct ? "feedback-correct" : missedTarget ? undefined : "feedback-incorrect"}>
          {note ? "注意「ん」的读法" : feedback.correct ? "答对了" : missedTarget ? "本题目标表达" : "这次没有答对"}
        </h2>
        {note && <p role="status">{note}</p>}
        {missedTarget && <p>{targetMiss}</p>}
        <ReviewAnswer feedback={feedback} />
        <StarterConceptLinks key={question?.id} revisitOnly={!feedback.correct} />
        <div className="study-actions">
          <button className="button primary full" type="button" onClick={onProceed}>
            {continueLabel}<ShortcutHint keys="Enter" />
          </button>
        </div>
      </section>
      {feedback.wordId && (
        <div className="study-card-footer">
          <StarterWordMastery key={feedback.wordId} wordId={feedback.wordId}
            declaredUntil={feedback.declaredUntil} onDeclared={onDeclared} />
        </div>
      )}
    </>
  );
}

export function StarterReviewView({ focus }: { focus?: WordPracticeDimension }) {
  const [state, setState] = useState<StarterReviewState | null>(null);
  const [graded, setGraded] = useState<(StarterReviewResult & { question?: StarterReviewQuestion; submittedAnswer?: string }) | null>(null);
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

  const submit = useCallback((action: Action, answeredQuestion?: StarterReviewQuestion) => {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    void requestApi<StarterReviewResult>(endpoint, action)
      .then((result) => {
        if (result.feedback) {
          setGraded({
            ...result,
            question: answeredQuestion,
            submittedAnswer: action.action === "answer" ? action.answer : undefined,
          });
        } else {
          setState(result.state);
        }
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
    if (questionId && question) submit({ action: "answer", questionId, answer: value, responseMs: responseDuration() }, question);
  }, [question, questionId, responseDuration, submit]);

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

  const listenOptions = !feedback && question?.kind === "listen" ? question.options : [];
  useStudyShortcuts({
    enabled: !busy,
    canAdvance: Boolean(feedback) || Boolean(!feedback && preview),
    optionCount: listenOptions.length,
    canReplayAudio: Boolean((!feedback && question?.kind === "listen") || (feedback && graded?.question?.kind === "listen")),
    onAdvance: () => {
      if (feedback) proceed();
      else if (preview) submit({ action: "continue-preview", previewId: preview.id });
    },
    onChoice: (index) => {
      const option = listenOptions[index];
      if (option) answer(option.id);
    },
  });

  function updateMastery({ nextDue, state: updated }: StarterMasteryResult) {
    setGraded((previous) => previous?.feedback ? {
      ...previous, state: updated, feedback: { ...previous.feedback, nextDue, declaredUntil: nextDue },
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
          <StarterReviewFeedbackPanel
            headingRef={heading}
            question={graded?.question}
            submittedAnswer={graded?.submittedAnswer}
            feedback={feedback}
            continueLabel={graded?.state.session?.preview ? "下一组" : graded?.state.session?.question ? "下一题" : "完成本轮"}
            onProceed={proceed}
            onDeclared={updateMastery}
          />
        )}
        {!feedback && preview && (
          <section className="panel stack" aria-labelledby="starter-review-heading" aria-busy={busy}>
            <div className="card-meta"><span>复习回顾</span></div>
            <h2 ref={heading} id="starter-review-heading" tabIndex={-1} className="sr-only">复习回顾</h2>
            <ul className={styles.examples}>
              {preview.cards.map(({ text, reading, meaning, audio }, index) => (
                <li key={index} className="stack">
                  <div className="example-block">
                    <p className="example-ja" lang="ja">{text}</p>
                    {reading !== text && <p className="example-reading" lang="ja">{reading}</p>}
                    <p className="example-meaning">{meaning}</p>
                  </div>
                  {audio && <AudioControls src={audio} label="播放读音" />}
                </li>
              ))}
            </ul>
            <button className="button primary full" type="button" disabled={busy}
              onClick={() => submit({ action: "continue-preview", previewId: preview.id })}>
              开始练习<ShortcutHint keys="Enter" />
            </button>
          </section>
        )}
        {!feedback && question && (
          <section className="panel stack" aria-labelledby="starter-review-heading" aria-busy={busy}>
            <div className="card-meta"><span>{questionLabels[question.kind]}</span></div>
            <h2 ref={heading} id="starter-review-heading" tabIndex={-1} className="sr-only">{questionLabels[question.kind]}</h2>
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
