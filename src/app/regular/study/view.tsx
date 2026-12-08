"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { N5StudyAction, N5StudyExample, N5StudyQuestion, N5StudyResource, N5StudyState } from "../../../domain/n5-study.ts";
import { AnswerForm, AudioControls, useAnswerDuration } from "../../exercise-controls.tsx";
import { OutsideInputReminder } from "../../outside-input-reminder.tsx";
import { ReportContentIssue, useReportAnswer } from "../../report-content-issue.tsx";
import styles from "../../starter-view.module.css";
import { requestApi } from "../../study-api.ts";

const endpoint = "/n5-study";
const stepLabels = { learn: "新学", review: "复习", practice: "新学练习" };
const audioPath = (source: string) => `/${source.replace(/^\/+/, "")}`;

function Examples({ examples }: { examples: N5StudyExample[] }) {
  return <ul className={styles.examples} aria-label="例句">
    {examples.map(({ text, reading, translation, audio }, index) => (
      <li className="stack" key={`${index}:${text}`}>
        <p className={styles.sentence} lang="ja">{text}</p>
        {reading !== text && <p lang="ja">{reading}</p>}
        {translation && <p>{translation}</p>}
        {audio && <audio controls preload="none" aria-label="播放例句" src={audioPath(audio)} style={{ maxWidth: "100%" }} />}
      </li>
    ))}
  </ul>;
}

function Reference({ resources }: { resources: N5StudyResource[] }) {
  return <details className="panel stack">
    <summary>N5 参考资料</summary>
    {resources.map(({ id, title, body, examples, checks }) => <details key={id}>
      <summary>{title}</summary>
      {body && <p style={{ whiteSpace: "pre-line" }}>{body}</p>}
      {examples?.length ? <Examples examples={examples} /> : null}
      {checks?.length ? <div className="stack">
        <h3>自查练习</h3>
        {checks.map(({ prompt, accepted, options }, index) => <section className="stack" key={`${index}:${prompt}`}>
          <p>{prompt}</p>
          {options && <ul>{options.map((option) => <li key={option}>{option}</li>)}</ul>}
          <details>
            <summary>核对参考答案</summary>
            <p>{accepted.join("／")}</p>
          </details>
        </section>)}
      </div> : null}
    </details>)}
  </details>;
}

function Practice({ question, disabled, answer, onDraft }: {
  question: N5StudyQuestion; disabled: boolean; answer: (value?: string) => void; onDraft: (value: string) => void;
}) {
  return <>
    {question.audio && <AudioControls src={audioPath(question.audio)} label="播放录音" />}
    {question.hint && <p className="muted">{question.hint}</p>}
    {question.kind === "input" ? (
      <AnswerForm instruction={question.prompt} busy={disabled} onAnswer={answer} onDraft={onDraft} />
    ) : (
      <>
        <p className="question-prompt" id="n5-study-prompt">{question.prompt}</p>
        <div className="stack" role="group" aria-labelledby="n5-study-prompt">
          {question.options?.map(({ id, label }) => <button className="button full" key={id} type="button"
            disabled={disabled} onClick={() => answer(id)}>{label}</button>)}
        </div>
        <button className="button minimal" type="button" disabled={disabled} onClick={() => answer()}>不知道</button>
      </>
    )}
  </>;
}

export function N5StudyView({ readingEnabled }: { readingEnabled: boolean }) {
  const [state, setState] = useState<N5StudyState | null>(null);
  const [failure, setFailure] = useState<{ message: string; retry?: N5StudyAction } | null>(null);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [answered, setAnswered] = useState(0);
  const request = useRef<AbortController | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    void requestApi<N5StudyState>(endpoint, undefined, controller.signal)
      .then((result) => { if (!controller.signal.aborted) setState(result); })
      .catch((error: Error) => { if (!controller.signal.aborted) setFailure({ message: error.message }); });
    return () => controller.abort();
  }, [reload]);

  useEffect(() => () => request.current?.abort(), []);

  const session = state?.session;
  const step = session?.step;
  const sessionId = session?.id;
  const questionId = step?.question?.id;
  const { input: reportInput, onDraft, recordSubmitted, clearInput } = useReportAnswer(questionId);
  const section = step?.id ?? state?.phase;
  const disabled = busy || Boolean(failure?.retry);
  const revealed = step?.feedback?.answer !== undefined;
  const elapsed = useAnswerDuration(step ? `${step.id}:${answered}:${revealed}` : undefined, !disabled);

  useEffect(() => {
    if (!section) return;
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [section]);

  const submit = useCallback(async (action: N5StudyAction) => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setFailure(null);
    setBusy(true);
    try {
      const result = await requestApi<N5StudyState>(endpoint, action, controller.signal);
      if (controller.signal.aborted) return;
      setState(result);
      if (action.action === "answer") {
        const options = result.session?.step.question?.options;
        recordSubmitted(action.questionId, options?.find(({ id }) => id === action.answer)?.label ?? action.answer);
        setAnswered((count) => count + 1);
      }
    } catch (error) {
      if (!controller.signal.aborted) setFailure({ message: error instanceof Error ? error.message : "日课暂时无法提交。", retry: action });
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }, [recordSubmitted]);

  const answer = useCallback((value = "") => {
    if (!disabled && sessionId && questionId) void submit({ action: "answer", sessionId, questionId,
      attemptId: crypto.randomUUID(), answer: value, elapsedMs: elapsed(), timing: "foreground" });
  }, [disabled, elapsed, questionId, sessionId, submit]);

  const retry = failure?.retry;
  const progress = state?.progress;
  const coverageComplete = progress && progress.total > 0 && progress.covered === progress.total;
  const canContinue = step?.kind === "learn" || step?.feedback?.correct || revealed;

  function refresh() {
    clearInput();
    setState(null);
    setFailure(null);
    setReload((version) => version + 1);
  }

  return <div className="app-shell">
    <header className={`study-top ${styles.top}`}>
      <Link className="button minimal" href="/">返回今日</Link>
      <h1>N5 日课</h1>
      {session && <span>{session.completed} / {session.total} 步 · 约 {Math.ceil(session.estimatedSeconds / 60)} 分钟</span>}
    </header>
    <main className={`study-main ${styles.main}`}>
      {!state && !failure && <p className="muted" role="status">正在加载日课…</p>}
      {failure && <section className="panel stack">
        <p className="error-message" role="alert">{failure.message}</p>
        {retry && <button className="button full" type="button" onClick={() => void submit(retry)}>重试</button>}
        <button className="button full" type="button" onClick={refresh}>重新加载</button>
      </section>}
      {state?.phase === "locked" && <section className="panel stack">
        <h2 ref={heading} tabIndex={-1}>完成核心起步课后开放</h2>
        <Link className="button full" href="/starter">进入起步期</Link>
      </section>}
      {session && step && <section className="panel stack" aria-busy={busy}>
        <p className="muted">{step.reviewPreview ? "复习回顾" : stepLabels[step.kind]}</p>
        <h2 ref={heading} tabIndex={-1}>{step.title}</h2>
        {step.reading && step.reading !== step.title && <p lang="ja">{step.reading}</p>}
        {step.meaning && <p>{step.meaning}</p>}
        {step.audio && <AudioControls src={audioPath(step.audio)} label="播放读音" />}
        {step.explanation && <p style={{ whiteSpace: "pre-line" }}>{step.explanation}</p>}
        {step.examples?.length ? <Examples examples={step.examples} /> : null}
        {step.question && !canContinue && <Practice key={step.question.id}
          question={step.question} disabled={disabled} answer={answer} onDraft={onDraft} />}
        {step.feedback && <div role="status">
          <p className={step.feedback.correct ? "feedback-correct" : "feedback-incorrect"}>{step.feedback.message}</p>
          {revealed && <p>参考答案 · {step.feedback.answer}</p>}
        </div>}
        {step.feedback?.correct === false && !revealed && <button className="button full" type="button" disabled={disabled}
          onClick={() => void submit({ action: "reveal", sessionId: session.id, stepId: step.id, foregroundMs: elapsed() })}>查看答案</button>}
        {canContinue && <button className="button primary full" type="button"
          disabled={disabled} onClick={() => void submit({ action: "next", sessionId: session.id, stepId: step.id, foregroundMs: elapsed() })}>
          {step.startsPractice ? "开始练习" : "继续"}
        </button>}
        {step.canDeclareMastered && <button className="button full" type="button" disabled={disabled}
          onClick={() => void submit({ action: "declare", sessionId: session.id, stepId: step.id, foregroundMs: elapsed() })}>已完全掌握</button>}
        <ReportContentIssue key={step.id} location={{ scope: "N5", sessionId: session.id, stepId: step.id }} busy={busy} input={reportInput} />
      </section>}
      {state && (state.phase === "ready" || state.phase === "done") && <section className="panel stack" aria-busy={busy}>
        <h2 ref={heading} tabIndex={-1}>{state.phase === "ready" ? "今天的学习计划" : "今天的日课已结束"}</h2>
        {state.budgetMinutes !== undefined && <Link href="/settings">每日学习时间 {state.budgetMinutes} 分钟</Link>}
        {state.remainingNewItems === 0 && <p>今日新学额度已用完，可以继续做已安排的复习。</p>}
        {progress && <dl className="metric-grid">
          <div><dt>已学知识点</dt><dd>{progress.covered} / {progress.total}</dd></div>
          <div><dt>当前已掌握</dt><dd>{progress.mastered} / {progress.total}</dd></div>
        </dl>}
        {coverageComplete && <p>日课目录已学完，可以继续复习和练习听读。</p>}
        {state.katakanaPending && <p>完成 <Link href="/katakana">片假名入门</Link> 后会开放外来词练习。</p>}
        {state.phase === "ready" && <button className="button primary full" type="button" disabled={disabled}
          onClick={() => void submit({ action: "start" })}>开始日课</button>}
        {state.phase === "done" && <OutsideInputReminder />}
      </section>}
      {state && state.phase !== "locked" && state.phase !== "active" && <nav aria-label="常规期扩展练习" className="panel stack">
        <Link className="button full" href="/review">今日复习</Link>
        <Link className="button full" href="/regular/listening">固定听读与回放</Link>
        {readingEnabled && <Link className="button full" href="/regular">常规期阅读</Link>}
      </nav>}
      {state?.phase !== "active" && state?.resources?.length ? <Reference resources={state.resources} /> : null}
    </main>
  </div>;
}
