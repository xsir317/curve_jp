"use client";

import { useCallback, useRef, useState, type FormEvent } from "react";
import { contentIssueInputLimit, type ContentIssueInput } from "../domain/content-issue.ts";
import type { FormalStudyLevel } from "../domain/formal-study.ts";
import styles from "./starter-view.module.css";
import { requestApi } from "./study-api.ts";

type ContentLocation = { lessonId: string; version: number } |
  { scope: FormalStudyLevel | "review"; sessionId: string; stepId: string };

export function useReportAnswer(stepKey?: string) {
  const [latest, setLatest] = useState<{ key: string; input: ContentIssueInput }>();
  const onDraft = useCallback((value: string) => {
    if (!stepKey) return;
    setLatest((previous) => ({ key: stepKey, input: {
      ...(previous?.key === stepKey && previous.input), draft: value.slice(0, contentIssueInputLimit) || undefined,
    } }));
  }, [stepKey]);
  const recordSubmitted = useCallback((key: string, value: string) => {
    setLatest({ key, input: { submitted: value.slice(0, contentIssueInputLimit) } });
  }, []);
  const clearInput = useCallback(() => setLatest(undefined), []);
  return { input: latest?.key === stepKey ? latest?.input : undefined, onDraft, recordSubmitted, clearInput };
}

export function ReportContentIssue({ location, busy, input }: { location: ContentLocation; busy: boolean; input?: ContentIssueInput }) {
  const [status, setStatus] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState("");
  const submitting = useRef(false);
  const hasInput = input?.submitted !== undefined || input?.draft !== undefined;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || submitting.current || status === "saved") return;

    const fields = new FormData(event.currentTarget);
    const kind = fields.get("kind");
    const note = String(fields.get("note") ?? "").trim();
    submitting.current = true;
    setStatus("saving");
    setError("");
    try {
      await requestApi<{ saved: true }>("/content-issues", { ...location, kind, ...(note ? { note } : {}), ...(hasInput && { input }) });
      setStatus("saved");
    } catch (cause) {
      setStatus("idle");
      setError(cause instanceof Error ? cause.message : "这次未能提交，请再试一次。");
    } finally {
      submitting.current = false;
    }
  }

  return (
    <details className={styles.contentIssue}>
      <summary>报告内容问题</summary>
      {status !== "saved" && (
        <form className="stack" onSubmit={submit}>
          <p className="field-note">提交时会附带当前内容和判分信息{hasInput ? "，以及下方显示的本题输入。" : "。"}</p>
          {hasInput && <dl className={styles.reportInput}>
            {input?.submitted !== undefined && <div><dt>已提交答案</dt><dd>{input.submitted || "（空白）"}</dd></div>}
            {input?.draft !== undefined && <div><dt>输入框里的内容</dt><dd>{input.draft}</dd></div>}
          </dl>}
          <label className="field">
            问题类型
            <select name="kind" defaultValue="" required disabled={busy || status === "saving"}>
              <option value="" disabled>选择问题类型</option>
              <option value="audio">音频或发音</option>
              <option value="text">文字或答案</option>
              <option value="other">其他内容问题</option>
            </select>
          </label>
          <label className="field">
            补充说明（可选）
            <textarea name="note" rows={3} maxLength={200} placeholder="可注明是哪一句或哪个词" disabled={busy || status === "saving"} />
          </label>
          {error && <p className="error-message" role="alert">{error}</p>}
          <button className="button" type="submit" disabled={busy || status === "saving"}>
            {status === "saving" ? "正在提交…" : "提交问题"}
          </button>
        </form>
      )}
      <p role="status" className="muted">{status === "saved" ? "已记录。你可以继续学习。" : ""}</p>
    </details>
  );
}
