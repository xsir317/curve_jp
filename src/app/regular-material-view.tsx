"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { RegularInputLesson, RegularInputState } from "../domain/regular-study.ts";
import styles from "./starter-view.module.css";
import { requestApi } from "./study-api.ts";
import { RegularPracticeView } from "./regular-practice-view.tsx";

const endpoint = "/regular-material";
const requestTimeoutMs = 12_000;
const pollDelayMs = 3_000;
const maxPolls = 90;

type RegularAction =
  | { action: "prepare" | "start" }
  | { action: "complete"; lessonId: string }
  | { action: "answer"; lessonId: string; index: number; optionId: string };

const idleMessages = {
  locked: "完成起步期课程后开放。",
  unavailable: "阅读材料暂不可用。",
  idle: "准备好材料后，就可以开始阅读。",
  failed: "这次未能准备好材料。请稍等片刻再试。",
  done: "今天的阅读已完成。",
};

async function requestState(parentSignal: AbortSignal, action?: RegularAction) {
  const request = new AbortController();
  const abort = () => request.abort();
  if (parentSignal.aborted) abort();
  else parentSignal.addEventListener("abort", abort, { once: true });
  let timedOut = false;
  const timer = window.setTimeout(() => {
    timedOut = true;
    abort();
  }, requestTimeoutMs);
  try {
    return await requestApi<RegularInputState>(endpoint, action, request.signal);
  } catch (cause) {
    if (timedOut) throw new Error("请求超时，请重新加载。");
    throw cause;
  } finally {
    window.clearTimeout(timer);
    parentSignal.removeEventListener("abort", abort);
  }
}

function Comprehension({ lesson, busy, submit }: {
  lesson: RegularInputLesson;
  busy: boolean;
  submit: (action: RegularAction) => void;
}) {
  const questions = lesson.comprehension;
  const unanswered = questions.findIndex(({ selected }) => selected === undefined);
  return (
    <section className="panel stack" aria-labelledby="regular-questions-heading" aria-busy={busy}>
      <h2 id="regular-questions-heading">理解题</h2>
      {questions.slice(0, unanswered < 0 ? questions.length : unanswered + 1)
        .map(({ prompt, options, selected, correct, correctOption }, index) => (
          <div className="stack" key={index}>
            <h3 id={`regular-question-${index}`}>第 {index + 1} 题</h3>
            <p>{prompt}</p>
            {selected === undefined ? (
              <div className="stack" role="group" aria-labelledby={`regular-question-${index}`}>
                {options.map(({ id, label }) => (
                  <button data-answer-option className="button full" key={id} type="button" disabled={busy}
                    onClick={() => submit({ action: "answer", lessonId: lesson.id, index, optionId: id })}>
                    {label}
                  </button>
                ))}
              </div>
            ) : (
              <p role="status" className={correct ? "feedback-correct" : "feedback-incorrect"}>
                {correct ? "答对了" : "正确答案"} · {options.find(({ id }) => id === correctOption)?.label}
              </p>
            )}
          </div>
        ))}
    </section>
  );
}

function InputLesson({ lesson, busy, submit }: {
  lesson: RegularInputLesson;
  busy: boolean;
  submit: (action: RegularAction) => void;
}) {
  return (
    <>
      <section className="panel stack" aria-labelledby="regular-input-heading">
        <h2 id="regular-input-heading">材料原文</h2>
        {lesson.lines.map(({ text }, index) => <p className={styles.sentence} lang="ja" key={index}>{text}</p>)}
        {lesson.lines.some(({ text, reading }) => text !== reading) && (
          <details className="answer-input-guide">
            <summary>查看假名</summary>
            <div lang="ja">
              {lesson.lines.map(({ reading }, index) => <p key={index}>{reading}</p>)}
            </div>
          </details>
        )}
      </section>
      <Comprehension lesson={lesson} busy={busy} submit={submit} />
      <RegularPracticeView key={lesson.id} lesson={lesson} busy={busy}
        onComplete={() => submit({ action: "complete", lessonId: lesson.id })} />
    </>
  );
}

export function RegularMaterialView() {
  const [state, setState] = useState<RegularInputState | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reloadVersion, setReloadVersion] = useState(0);
  const actionRequest = useRef<AbortController | null>(null);
  const phase = state?.phase;

  useEffect(() => {
    const request = new AbortController();
    void requestState(request.signal)
      .then((result) => { if (!request.signal.aborted) setState(result); })
      .catch((cause: Error) => { if (!request.signal.aborted) setError(cause.message); });
    return () => request.abort();
  }, [reloadVersion]);

  useEffect(() => {
    if (phase !== "preparing") return;
    const request = new AbortController();
    let timer = 0;
    let polls = 0;
    let checking = false;

    function schedule(delay = pollDelayMs) {
      window.clearTimeout(timer);
      if (document.hidden || checking) return;
      if (polls >= maxPolls) {
        setError("材料仍在准备。可以刷新状态或稍后回来。");
        return;
      }
      timer = window.setTimeout(() => void poll(), delay);
    }

    async function poll() {
      if (document.hidden || request.signal.aborted) return;
      checking = true;
      polls++;
      try {
        const result = await requestState(request.signal);
        if (request.signal.aborted) return;
        setState(result);
        if (result.phase !== "preparing") return;
      } catch (cause) {
        if (!request.signal.aborted) setError(cause instanceof Error ? cause.message : "暂时无法获取材料状态。");
        return;
      } finally {
        checking = false;
      }
      schedule();
    }

    const onVisibility = () => schedule(0);
    document.addEventListener("visibilitychange", onVisibility);
    schedule();
    return () => {
      request.abort();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [phase]);

  useEffect(() => () => actionRequest.current?.abort(), []);

  async function submit(action: RegularAction) {
    if (actionRequest.current) return;
    const request = new AbortController();
    actionRequest.current = request;
    setError("");
    setBusy(true);
    try {
      const result = await requestState(request.signal, action);
      if (!request.signal.aborted) setState(result);
    } catch (cause) {
      if (!request.signal.aborted) setError(cause instanceof Error ? cause.message : "操作失败，请再试一次。");
    } finally {
      actionRequest.current = null;
      if (!request.signal.aborted) setBusy(false);
    }
  }

  function reload() {
    setError("");
    setState(null);
    setReloadVersion((version) => version + 1);
  }

  return (
    <div className="app-shell">
      <header className={`study-top ${styles.top}`}>
        <Link className="button minimal" href="/">返回今日</Link>
        <h1>常规期阅读</h1>
      </header>
      <main className={`study-main ${styles.main}`}>
        {!state && !error && <p className="muted" role="status">正在加载阅读材料…</p>}
        {error && (
          <section className="panel stack">
            <p className="error-message" role="alert">{error}</p>
            <button className="button full" type="button" disabled={busy} onClick={reload}>重新加载</button>
          </section>
        )}
        {phase === "active" && state?.lesson && <InputLesson lesson={state.lesson} busy={busy} submit={submit} />}
        {phase && phase !== "active" && (
          <section className="panel stack" aria-busy={busy}>
            {(phase === "idle" || phase === "ready" || phase === "failed") && (
              <Link className="button full" href="/starter/review">先复习词汇和句型</Link>
            )}
            {phase === "preparing" ? <p role="status">正在准备材料。可以稍后回来查看。</p>
              : phase === "ready" ? (
                <button className="button primary full" type="button" disabled={busy}
                  onClick={() => void submit({ action: "start" })}>开始阅读</button>
              ) : <p>{idleMessages[phase]}</p>}
            {state?.summary && (
              <>
                <h2>今日小结</h2>
                <dl>
                  <div>
                    <dt>阅读理解</dt><dd>{state.summary.comprehension.correct} / {state.summary.comprehension.answered} 题答对</dd>
                  </div>
                  {([
                    ["今日引入", state.summary.introduced],
                    ["已通过验证", state.summary.verified],
                    ["到期复习中答错", state.summary.missedReviews],
                    ["求助过", state.summary.help],
                  ] as const).map(([label, items]) => items.length > 0 && (
                    <div key={label}><dt>{label}</dt><dd>{items.join("、")}</dd></div>
                  ))}
                </dl>
              </>
            )}
            {(phase === "idle" || phase === "failed") && (
              <button className="button primary full" type="button" disabled={busy}
                onClick={() => void submit({ action: "prepare" })}>
                {phase === "failed" ? "重试准备材料" : "准备材料"}
              </button>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
