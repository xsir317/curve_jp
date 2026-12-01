"use client";

import { useRef, useState } from "react";
import type { StarterMasteryResult } from "../domain/study.ts";
import { requestApi } from "./study-api.ts";
import styles from "./starter-view.module.css";

const studyDate = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric", month: "numeric", day: "numeric", timeZone: "Asia/Shanghai",
});

export function StarterWordMastery({ wordId, declaredUntil, onDeclared }: {
  wordId: string;
  declaredUntil?: string;
  onDeclared?: (result: StarterMasteryResult) => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [nextDue, setNextDue] = useState<string>();
  const [error, setError] = useState("");
  const submitting = useRef(false);
  const active = nextDue ?? declaredUntil;

  async function declare() {
    if (submitting.current) return;
    submitting.current = true;
    setSaving(true);
    setError("");
    try {
      const result = await requestApi<StarterMasteryResult>("/api/starter-review", { action: "declare", itemId: wordId });
      setNextDue(result.nextDue);
      setConfirm(false);
      onDeclared?.(result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "这次未能保存，请再试一次。");
    } finally {
      setSaving(false);
      submitting.current = false;
    }
  }

  return (
    <details className={styles.masteryDeclaration}>
      <summary>掌握设置</summary>
      {active ? (
        <p className="muted" role="status">
          已声明完全掌握。{!onDeclared && <>下次抽查 <time dateTime={active}>{studyDate.format(new Date(active))}</time></>}
        </p>
      ) : confirm ? (
        <div className="stack">
          <p>这个词将退出日常复习，两个月后参加首次抽查。</p>
          <div className={styles.lookupActions}>
            <button className="button" type="button" disabled={saving} onClick={() => void declare()}>
              {saving ? "正在保存…" : "确认声明"}
            </button>
            <button className="button minimal" type="button" disabled={saving} onClick={() => { setConfirm(false); setError(""); }}>取消</button>
          </div>
        </div>
      ) : <button className="button" type="button" onClick={() => setConfirm(true)}>已完全掌握</button>}
      {error && <p className="error-message" role="alert">{error}</p>}
    </details>
  );
}
