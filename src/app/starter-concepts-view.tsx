"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { StarterConceptAction, StarterConceptResult, StarterConceptState } from "../domain/study.ts";
import { AudioControls } from "./exercise-controls.tsx";
import { requestApi } from "./study-api.ts";
import styles from "./starter-view.module.css";

const endpoint = "/starter-concepts";
export const starterConceptsHref = "/starter/concepts";

type ConceptMessage = { text: string; kind: "success" | "incorrect" | "error" };

export function StarterConceptLinks({ lessonId, revisitOnly = false }: { lessonId?: string; revisitOnly?: boolean }) {
  const [state, setState] = useState<StarterConceptState | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void requestApi<StarterConceptState>(endpoint, undefined, controller.signal)
      .then((value) => { if (!controller.signal.aborted) setState(value); })
      .catch(() => { if (!controller.signal.aborted) setState(null); });
    return () => controller.abort();
  }, [lessonId]);

  const suggested = state?.concepts.filter((concept) => concept.suggested &&
    (!lessonId || concept.lessonIds.includes(lessonId)) && (!revisitOnly || concept.suggested === "revisit")) ?? [];
  if (!suggested.length) return null;

  return (
    <div className="stack">
      {suggested.map(({ id, title, suggested: reason }) => (
        <Link key={id} className="button full" href={`${starterConceptsHref}#${encodeURIComponent(id)}`}>
          {reason === "revisit" ? "建议回看" : "看看讲解"} · {title}
        </Link>
      ))}
    </div>
  );
}

export function StarterConceptsView() {
  const [state, setState] = useState<StarterConceptState | null>(null);
  const [loadError, setLoadError] = useState("");
  const [loadVersion, setLoadVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<Record<string, ConceptMessage>>({});
  const submitting = useRef(false);
  const activeAudio = useRef<HTMLAudioElement>(null);
  const ready = state !== null;

  useEffect(() => {
    const controller = new AbortController();
    void requestApi<StarterConceptState>(endpoint, undefined, controller.signal)
      .then((value) => { if (!controller.signal.aborted) setState(value); })
      .catch((error: Error) => { if (!controller.signal.aborted) setLoadError(error.message); });
    return () => controller.abort();
  }, [loadVersion]);

  useEffect(() => {
    if (!ready) return;
    const scrollToConcept = () => {
      try {
        const target = document.getElementById(decodeURIComponent(window.location.hash.slice(1)));
        target?.scrollIntoView({ block: "start" });
        target?.focus({ preventScroll: true });
      } catch (error) {
        if (!(error instanceof URIError)) throw error;
      }
    };
    scrollToConcept();
    window.addEventListener("hashchange", scrollToConcept);
    return () => window.removeEventListener("hashchange", scrollToConcept);
  }, [ready]);

  async function submit(action: StarterConceptAction) {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setMessages((previous) => {
      const next = { ...previous };
      delete next[action.id];
      return next;
    });
    try {
      const result = await requestApi<StarterConceptResult>(endpoint, action);
      setState(result.state);
      const card = result.state.concepts.find(({ id }) => id === action.id);
      const message: ConceptMessage = result.correct === false
        ? { kind: "incorrect", text: "这次没有答对。再看一遍例句，然后试一次。" }
        : { kind: "success", text: action.action === "revisit" ? "已记录回看。" :
          card?.state === "read" ? "讲解已读。" : "答对了。请继续下一题。" };
      setMessages((previous) => ({ ...previous, [action.id]: message }));
    } catch (error) {
      setMessages((previous) => ({ ...previous, [action.id]: {
        kind: "error", text: error instanceof Error ? error.message : "这次未能保存，请再试一次。",
      } }));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="app-shell">
      <header className={`study-top ${styles.top}`}>
        <Link className="button minimal" href="/starter">返回起步课</Link>
        <h1>起步手册</h1>
      </header>
      <main className={`study-main ${styles.main}`}>
        {!state && !loadError && <p className="muted" role="status">正在加载起步手册…</p>}
        {loadError && (
          <section className="panel stack">
            <p className="error-message" role="alert">{loadError}</p>
            <button className="button" type="button" onClick={() => {
              setLoadError("");
              setLoadVersion((version) => version + 1);
            }}>重新加载</button>
          </section>
        )}
        {state?.concepts.length === 0 && !state.explanations?.length && !state.readings?.length && (
          <p className="panel">接触课内例句后，相关讲解会出现在这里。</p>
        )}
        {state?.concepts.map(({ id, title, examples, body, check, state: readingState, suggested }) => {
          const message = messages[id];
          return (
            <article id={id} key={id} className={`panel stack ${styles.conceptPanel}`} tabIndex={-1}>
              <h2>{title}</h2>
              <ol className={styles.dialogue} aria-label="例句">
                {examples.map(({ reading, zh, audio }, index) => (
                  <li key={index} className={styles.dialogueLine}>
                    <div>
                      <p className={styles.sentence} lang="ja">{reading}</p>
                      <p className="muted">{zh}</p>
                    </div>
                    {audio && <AudioControls src={audio} label={`播放第 ${index + 1} 句`} activeAudio={activeAudio} />}
                  </li>
                ))}
              </ol>
              <p className={styles.conceptExplanation}>{body}</p>
              {check && (
                <div className="stack" role="group" aria-labelledby={`${id}-question`}>
                  <p id={`${id}-question`} className="question-prompt">{check.prompt}</p>
                  {check.options.map((option, index) => (
                    <button data-answer-option key={index} className="button full" type="button" disabled={busy}
                      onClick={() => void submit({ id, action: "answer", checkId: check.id, option: index })}>
                      {option}
                    </button>
                  ))}
                </div>
              )}
              {!check && readingState === "unread" && (
                <button className="button full" type="button" disabled={busy}
                  onClick={() => void submit({ id, action: "complete" })}>读完了</button>
              )}
              {readingState === "read" && suggested === "revisit" && (
                <button className="button full" type="button" disabled={busy}
                  onClick={() => void submit({ id, action: "revisit" })}>记为已回看</button>
              )}
              {message ? (
                <p role={message.kind === "error" ? "alert" : "status"}
                  className={message.kind === "success" ? "feedback-correct" :
                    message.kind === "incorrect" ? "feedback-incorrect" : "error-message"}>{message.text}</p>
              ) : readingState === "read" && <p className="muted">已读</p>}
            </article>
          );
        })}
        {Boolean(state?.explanations?.length) && (
          <section className="panel stack" aria-labelledby="starter-explanations-heading">
            <h2 id="starter-explanations-heading">词汇与句型</h2>
            <dl className={styles.examples}>
              {state?.explanations?.map(({ id, label, meaning }) => (
                <div key={id}><dt lang="ja">{label}</dt><dd>{meaning}</dd></div>
              ))}
            </dl>
          </section>
        )}
        {Boolean(state?.readings?.length) && (
          <section className="panel stack" aria-labelledby="starter-reading-heading">
            <h2 id="starter-reading-heading">补充阅读</h2>
            {state?.readings?.map(({ id, title, lines }) => (
              <article key={id} className="stack">
                <h3>{title}</h3>
                <ol className={styles.dialogue} aria-label="对话">
                  {lines.map(({ id: lineId, speaker, text }) => (
                    <li key={lineId} className={styles.dialogueLine}>
                      <div>
                        <p className="muted">{speaker}</p>
                        <p className={styles.sentence} lang="ja">{text}</p>
                      </div>
                    </li>
                  ))}
                </ol>
                <details className="answer-input-guide">
                  <summary>查看假名和译文</summary>
                  <ol className={styles.dialogue}>
                    {lines.map(({ id: lineId, speaker, reading, zh }) => (
                      <li key={lineId} className={styles.dialogueLine}>
                        <div>
                          <p className="muted">{speaker}</p>
                          <p lang="ja">{reading}</p>
                          <p className="muted">{zh}</p>
                        </div>
                      </li>
                    ))}
                  </ol>
                </details>
              </article>
            ))}
          </section>
        )}
      </main>
    </div>
  );
}
