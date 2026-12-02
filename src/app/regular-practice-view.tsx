"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { RegularPracticeAction, RegularPracticeState } from "../domain/regular-practice.ts";
import type { RegularInputLesson } from "../domain/regular-study.ts";
import { requestApi } from "./study-api.ts";

const endpoint = "/api/regular-practice";

export function RegularPracticeView({ lesson, busy, onComplete }: {
  lesson: RegularInputLesson;
  busy: boolean;
  onComplete: () => void;
}) {
  const [state, setState] = useState<RegularPracticeState | null>(null);
  const [pending, setPending] = useState<RegularPracticeAction | null>(null);
  const [error, setError] = useState("");
  const actionRequest = useRef<AbortController | null>(null);
  const readRevision = useRef(0);
  const { id, step, productionPrompt } = lesson;

  useEffect(() => {
    const request = new AbortController();
    const revision = ++readRevision.current;
    void requestApi<RegularPracticeState>(`${endpoint}?lesson=${encodeURIComponent(id)}`, undefined, request.signal)
      .then((data) => {
        if (!request.signal.aborted && revision === readRevision.current && !actionRequest.current) setState(data);
      })
      .catch(() => { /* Reading can continue if the optional practice is unavailable. */ });
    return () => request.abort();
  }, [id, step]);

  useEffect(() => () => actionRequest.current?.abort(), []);

  async function submit(event: FormEvent<HTMLFormElement>, action: RegularPracticeAction) {
    event.preventDefault();
    if (actionRequest.current || busy) return;
    const input = String(new FormData(event.currentTarget).get("answer") ?? "").trim();
    if (!input) {
      setError("请先填写内容。");
      return;
    }
    const request = new AbortController();
    actionRequest.current = request;
    setPending(action);
    setError("");
    try {
      const updated = await requestApi<RegularPracticeState>(endpoint, { action, lessonId: id, input }, request.signal);
      if (!request.signal.aborted) {
        readRevision.current++;
        setState(updated);
      }
    } catch (cause) {
      if (!request.signal.aborted) setError(cause instanceof Error ? cause.message : "处理失败，请再试一次。");
    } finally {
      actionRequest.current = null;
      if (!request.signal.aborted) setPending(null);
    }
  }

  const production = step === "practice" ? state?.production : null;
  const followup = state?.followup;
  const disabled = busy || pending !== null;
  return (
    <>
      {followup && (
        <section className="panel stack" aria-labelledby="regular-followup-heading">
          <h2 id="regular-followup-heading">问一下</h2>
          <p>关于<span lang="ja">「{followup.topic}」</span></p>
          {followup.answer ? <p role="status">{followup.answer}</p> : (
            <form className="stack" onSubmit={(event) => void submit(event, "followup")}>
              <label className="field">
                <span>你的问题</span>
                <textarea className="answer-input" name="answer" rows={2} maxLength={240} required readOnly={disabled} />
              </label>
              <button className="button" disabled={disabled}>{pending === "followup" ? "正在查看讲解…" : "提交问题"}</button>
            </form>
          )}
        </section>
      )}
      {step === "practice" && productionPrompt && (
        <section className="panel stack" aria-labelledby="regular-practice-heading">
          <h2 id="regular-practice-heading">试着用日语回答</h2>
          <p>{productionPrompt}</p>
          {production?.step === "reviewed" && (
            <div className="stack" role="status">
              <p>{production.hint}</p>
              <p>参考答案 <span lang="ja">{production.reference.text}</span></p>
              <p>{production.explanation}</p>
            </div>
          )}
          {production && production.step !== "reviewed" && (
            <form className="stack" onSubmit={(event) => void submit(event, production.step)}>
              {production.step === "revision" && <p role="status">{production.hint}</p>}
              <label className="field">
                <span>{production.step === "revision" ? "修改一次" : "你的日语答案"}</span>
                <textarea className="answer-input" name="answer" lang="ja" rows={2} maxLength={240}
                  autoCorrect="off" spellCheck={false} required readOnly={disabled} />
              </label>
              <button className="button" disabled={disabled}>
                {pending === "draft" || pending === "revision" ? "正在批改…" : production.step === "revision" ? "提交修改" : "提交答案"}
              </button>
            </form>
          )}
          <button className="button primary full" type="button" disabled={disabled} onClick={onComplete}>完成阅读</button>
        </section>
      )}
      {error && <p className="error-message" role="alert">{error}</p>}
    </>
  );
}
