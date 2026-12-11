"use client";

import { useState } from "react";
import styles from "./starter-view.module.css";

export function FormalMasteryDeclaration({ disabled, onDeclare }: {
  disabled: boolean;
  onDeclare: () => void;
}) {
  const [confirm, setConfirm] = useState(false);

  return (
    <details className={styles.masteryDeclaration}>
      <summary>掌握设置</summary>
      {confirm ? (
        <div className="stack">
          <p className="field-note">这个知识点将退出日常复习，两个月后抽查一次。</p>
          <div className={styles.lookupActions}>
            <button className="button" type="button" disabled={disabled} onClick={() => {
              setConfirm(false);
              onDeclare();
            }}>确认声明</button>
            <button className="button minimal" type="button" disabled={disabled} onClick={() => setConfirm(false)}>取消</button>
          </div>
        </div>
      ) : (
        <button className="button" type="button" disabled={disabled} onClick={() => setConfirm(true)}>已完全掌握</button>
      )}
    </details>
  );
}
