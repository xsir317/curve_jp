"use client";

import Link from "next/link";
import type { FormEvent } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { StarterStudyAction, StarterStudyState, StarterWordLookup } from "../domain/study.ts";
import { AnswerForm, AudioControls, useAnswerDuration } from "./exercise-controls.tsx";
import { StarterConceptLinks, starterConceptsHref } from "./starter-concepts-view.tsx";
import { StarterWordMastery } from "./starter-word-mastery.tsx";
import { requestApi } from "./study-api.ts";
import styles from "./starter-view.module.css";

type Lesson = NonNullable<StarterStudyState["lesson"]>;
type Step = Lesson["step"];

const endpoint = "/api/starter";
const stages = [
  { stage: "listen", label: "先听" },
  { stage: "read", label: "看对话" },
  { stage: "word", label: "单词读音" },
  { stage: "dictation", label: "听写" },
  { stage: "substitution", label: "替换" },
  { stage: "complete", label: "小结" },
] as const;

const readAdvanceLabel = {
  word: "开始单词读音",
  dictation: "开始听写",
  substitution: "继续替换练习",
} as const;

function SubmittingButton({ children, busy, onClick }: {
  children: string;
  busy: boolean;
  onClick: () => void;
}) {
  return <button type="button" className="button primary full" disabled={busy} onClick={onClick}>{busy ? "正在保存…" : children}</button>;
}

function LookupText({ word, busy, detailsId, onLookup }: {
  word: StarterWordLookup; busy: boolean; detailsId: string; onLookup: (id: string) => void;
}) {
  function reveal() {
    if (busy) return;
    if (word.details) document.getElementById(detailsId)?.focus();
    else onLookup(word.id);
  }

  return (
    <button className={word.readingMastered || word.details ? styles.lookupKnown : styles.lookupTrigger}
      type="button" lang="zh-CN" aria-label={`查看「${word.text}」的假名和词义`}
      aria-expanded={Boolean(word.details)} aria-controls={word.details ? detailsId : undefined} aria-disabled={busy} onClick={reveal}>
      {word.details ? <ruby lang="ja">{word.text}<rt>{word.details.reading}</rt></ruby> : <span lang="ja">{word.text}</span>}
    </button>
  );
}

function ReadDialogue({ step, busy, onLookup }: {
  step: Extract<Step, { kind: "read" }>; busy: boolean; onLookup: (id: string) => void;
}) {
  const activeAudio = useRef<HTMLAudioElement>(null);
  return (
    <>
      <section className="panel stack" aria-labelledby="starter-dialogue">
        <h2 id="starter-dialogue">对话</h2>
        {step.showLookupNotice && <p className="muted">查看学过的词，会让它更早回到复习里。</p>}
        <ol className={styles.dialogue}>
          {step.dialogue.map(({ reading, zh, audio, parts, lookups = [] }, index) => {
            const terms = new Map(lookups.map((word) => [word.id, word]));
            const inlineIds = new Set(parts?.flatMap((part) => typeof part === "string" ? [] : [part.itemId]));
            const extra = lookups.filter(({ id }) => !inlineIds.has(id));
            const detailsId = (itemId: string) => `starter-lookup-${index}-${itemId}`;
            return (
              <li className={styles.dialogueLine} key={index}>
                <div>
                  <p lang="ja" className={styles.sentence}>{(parts ?? [reading]).map((part, partIndex) => typeof part === "string"
                    ? part
                    : <LookupText key={partIndex} word={terms.get(part.itemId)!} busy={busy}
                      detailsId={detailsId(part.itemId)} onLookup={onLookup} />)}</p>
                  <p className="muted">{zh}</p>
                  {extra.length > 0 && <div className={styles.lookupActions}>
                    {extra.map((word) => <LookupText key={word.id} word={word} busy={busy} detailsId={detailsId(word.id)} onLookup={onLookup} />)}
                  </div>}
                </div>
                <AudioControls src={audio} label={`播放第 ${index + 1} 句`} activeAudio={activeAudio} />
                {lookups.map(({ id, text, details }) => details && (
                  <div key={id} id={detailsId(id)} className={styles.lookupDetails} tabIndex={-1}>
                    <p className="muted"><span lang="ja">{text}</span> · {details.meaning}</p>
                    <StarterWordMastery wordId={id} declaredUntil={details.declaredUntil} />
                  </div>
                ))}
              </li>
            );
          })}
        </ol>
      </section>
      {step.words.length > 0 && (
        <section className="panel stack" aria-labelledby="starter-vocabulary">
          <h2 id="starter-vocabulary">本课单词</h2>
          <ul className={styles.examples}>
            {step.words.map(({ reading, meaning, audio }, index) => (
              <li className={styles.dialogueLine} key={index}>
                <div><p lang="ja">{reading}</p><p className={styles.wordMeaning}>{meaning}</p></div>
                {audio && <AudioControls src={audio} label={`播放 ${reading}`} activeAudio={activeAudio} />}
              </li>
            ))}
          </ul>
        </section>
      )}
      {step.patterns.length > 0 && (
        <section className="panel stack" aria-labelledby="starter-patterns">
          <h2 id="starter-patterns">本课句型</h2>
          <dl className={styles.examples}>
            {step.patterns.map(({ pattern, meaning }, index) => (
              <div key={index}><dt lang="ja">{pattern}</dt><dd>{meaning}</dd></div>
            ))}
          </dl>
        </section>
      )}
    </>
  );
}

function StarterExercise({ lesson, busy, submit }: {
  lesson: Lesson;
  busy: boolean;
  submit: (action: StarterStudyAction) => void;
}) {
  const { id: lessonId, version, step } = lesson;
  const responseDuration = useAnswerDuration(version);
  const advance = () => submit({ action: "advance", lessonId, version });
  const answer = useCallback((value?: string) => submit({
    action: "answer", lessonId, version, answer: value ?? "", responseMs: responseDuration(),
  }), [lessonId, version, submit, responseDuration]);
  const reread = () => submit({ action: "reread", lessonId, version });

  switch (step.kind) {
    case "listen":
      return (
        <section className={`panel stack ${styles.centered}`} aria-label="先听对话">
          <h2>先听一遍对话</h2>
          <AudioControls src={step.audio} label="播放对话" onComplete={() => {
            void requestApi("/api/starter-replay", { lessonId, audio: step.audio }).catch(() => {
              // A missing replay record must not interrupt the lesson.
            });
          }} />
          <SubmittingButton busy={busy} onClick={advance}>显示对话</SubmittingButton>
        </section>
      );
    case "read":
      return (
        <>
          <ReadDialogue step={step} busy={busy} onLookup={(itemId) => submit({ action: "lookup", lessonId, version, itemId })} />
          <StarterConceptLinks lessonId={lessonId} />
          <SubmittingButton busy={busy} onClick={advance}>
            {readAdvanceLabel[step.resumeAt]}
          </SubmittingButton>
        </>
      );
    case "word":
      return (
        <section className={`panel stack ${styles.centered}`} aria-label="单词读音">
          <p className={styles.chinesePrompt}>{step.prompt}</p>
          {step.incorrect && <p className="error-message" role="status">读音有出入。可以回看对话再试一次。</p>}
          <AnswerForm key={version} instruction="用假名或罗马字写出这个词的读音" busy={busy} onAnswer={answer} />
          <button type="button" className="button minimal" disabled={busy} onClick={reread}>回看对话</button>
        </section>
      );
    case "word-result":
      return (
        <section className={`panel stack ${styles.centered}`} aria-label="单词写法">
          <h2 className="feedback-correct" role="status">读音正确</h2>
          <dl className={styles.result}>
            <div><dt>写法</dt><dd lang="ja" className={styles.sentence}>{step.text}</dd></div>
            <div><dt>读音</dt><dd lang="ja">{[step.reading, ...(step.alternateReadings ?? [])].join("／")}</dd></div>
            <div><dt>词义</dt><dd>{step.meaning}</dd></div>
          </dl>
          {step.audio && <AudioControls src={step.audio} label="播放单词" />}
          <StarterConceptLinks key={version} lessonId={lessonId} />
          <SubmittingButton busy={busy} onClick={advance}>{step.next === "word" ? "下一个单词" : "开始听写"}</SubmittingButton>
        </section>
      );
    case "dictation":
    case "substitution": {
      const isDictation = step.kind === "dictation";
      return (
        <section className={`panel stack ${styles.centered}`} aria-label={isDictation ? "听写" : "句型替换"}>
          {isDictation
            ? <AudioControls src={step.audio} autoPlay label="播放听写句" />
            : <p className={styles.chinesePrompt}>{step.zh}</p>}
          {step.incorrect && <p className="error-message" role="status">
            {isDictation ? "听写有出入。可以再听一次或回看对话。" : "这句还有出入。可以用对话里的句型再试一次。"}
          </p>}
          <p className="muted">可用汉字、假名或罗马字。用罗马字输入助词时，「は」键入 ha，「を」键入 wo。</p>
          <AnswerForm key={version} instruction={isDictation ? "键入听到的句子" : "用学过的句型写出这句话"} busy={busy} onAnswer={answer} />
          <button type="button" className="button minimal" disabled={busy} onClick={reread}>回看对话</button>
        </section>
      );
    }
    case "dictation-result":
    case "substitution-result":
      return (
        <section className={`panel stack ${styles.centered}`} aria-label="正确写法">
          <h2 className="feedback-correct" role="status">{step.kind === "dictation-result" ? "听写正确" : "替换练习正确"}</h2>
          <dl className={styles.result}>
            <div><dt>写法</dt><dd lang="ja" className={styles.sentence}>{step.text}</dd></div>
            <div><dt>读音</dt><dd lang="ja">{step.reading}</dd></div>
            <div><dt>句意</dt><dd>{step.zh}</dd></div>
          </dl>
          <AudioControls src={step.audio} label="播放句子" />
          <SubmittingButton busy={busy} onClick={advance}>{step.kind === "dictation-result" ? "开始替换练习" : "完成本课"}</SubmittingButton>
        </section>
      );
    case "complete":
      return null;
  }
}

function ReportContentIssue({ lesson, busy }: { lesson: Lesson; busy: boolean }) {
  const [status, setStatus] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState("");
  const submitting = useRef(false);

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
      await requestApi<{ saved: true }>("/api/content-issues", {
        lessonId: lesson.id, version: lesson.version, kind, ...(note ? { note } : {}),
      });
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

export function StarterView() {
  const [state, setState] = useState<StarterStudyState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loadVersion, setLoadVersion] = useState(0);
  const submitting = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    void requestApi<StarterStudyState>(endpoint, undefined, controller.signal)
      .then((value) => { if (!controller.signal.aborted) setState(value); })
      .catch((cause: Error) => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [loadVersion]);

  const submit = useCallback((action: StarterStudyAction) => {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    void requestApi<StarterStudyState>(endpoint, action)
      .then(setState)
      .catch((cause: Error) => setError(cause.message))
      .finally(() => {
        submitting.current = false;
        setBusy(false);
      });
  }, []);

  const lesson = state?.lesson;
  const kind = lesson?.step.kind;
  const chineseUsageNotes = lesson?.step.kind === "complete" ? lesson.step.chineseUsageNotes : undefined;
  const lessonNotes = lesson?.step.kind === "complete" ? lesson.step.lessonNotes : undefined;
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [lesson?.id, kind]);

  function reload() {
    setState(null);
    setError("");
    setLoadVersion((version) => version + 1);
  }

  return (
    <div className="app-shell">
      <header className={`study-top ${styles.top}`}>
        <Link className="button minimal" href="/">返回今日</Link>
        <h1>{lesson ? lesson.title : "起步课"}</h1>
        {lesson && <span className="muted">{lesson.optional ? "选修 · " : ""}第 {lesson.number} 课</span>}
      </header>
      <main className={`study-main ${styles.main}`}>
        {error && (
          <div className="panel stack">
            <p className="error-message" role="alert">{error}</p>
            <button type="button" className="button" disabled={busy} onClick={reload}>重新加载课程</button>
          </div>
        )}
        {!state && !error && <p className="muted" role="status">正在加载起步课…</p>}
        {state && !state.eligible && (
          <section className="panel stack" aria-label="起步课解锁条件">
            <h2>完成平假名学习后开放</h2>
            <p className="muted">通过后可学习 {state.total} 节起步对话，练习单词读音、听写和句型替换。</p>
            <Link className="button primary full" href="/">继续平假名学习</Link>
          </section>
        )}
        {state?.eligible && lesson && (
          <ol className={styles.stages} aria-label="本课环节">
            {stages.map(({ stage, label }) => <li key={stage}
              aria-current={kind === stage || kind === `${stage}-result` ? "step" : undefined}>{label}</li>)}
          </ol>
        )}
        {state?.eligible && lesson && kind !== "complete" && (
          <>
            <StarterExercise key={`${lesson.id}:${kind}`} lesson={lesson} busy={busy} submit={submit} />
            <ReportContentIssue key={`${lesson.id}:${lesson.version}`} lesson={lesson} busy={busy} />
          </>
        )}
        {state?.eligible && (!lesson || kind === "complete") && (
          <section className="panel stack" aria-label={lesson ? "起步课小结" : "起步课安排"}>
            <h2>{lesson ? "本课已完成" : "固定对话练习"}</h2>
            {!lesson?.optional && <p className="muted">核心起步课已完成 {state.completed} / {state.total} 课。</p>}
            {!lesson && state.nextLesson?.number === 1 && (
              <p>起步对话多用「です・ます」礼貌体。词典里常见的「行く」和对话里的「行きます」是同一个词的两种形式。</p>
            )}
            {chineseUsageNotes && chineseUsageNotes.length > 0 && (
              <section className="stack" aria-labelledby="starter-chinese-usage">
                <h3 id="starter-chinese-usage">中日词义辨析</h3>
                <dl className={styles.examples}>
                  {chineseUsageNotes.map(({ id, form, reading, meaning, hint }) => (
                    <div key={id}>
                      <dt><span lang="ja">{form}（{reading}）</span> · {meaning}</dt>
                      <dd>{hint}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            )}
            {lessonNotes && lessonNotes.length > 0 && (
              <section className="stack" aria-labelledby="starter-lesson-notes">
                <h3 id="starter-lesson-notes">本课要点</h3>
                <ul>{lessonNotes.map((note) => <li key={note}>{note}</li>)}</ul>
              </section>
            )}
            {lesson && <StarterConceptLinks lessonId={lesson.id} />}
            {state.nextLesson ? (
              <SubmittingButton busy={busy} onClick={() => submit({ action: "start" })}>
                {`开始第 ${state.nextLesson.number} 课 · ${state.nextLesson.title}`}
              </SubmittingButton>
            ) : state.optional ? (
              <Link className="button primary full" href="/katakana">进入片假名</Link>
            ) : (
              <Link className="button primary full" href="/">返回今日</Link>
            )}
            {state.optional && (
              <section className="stack" aria-labelledby="starter-optional">
                <h3 id="starter-optional">选修对话练习</h3>
                <p className="muted">已完成 {state.optional.completed} / {state.optional.total} 课。</p>
                {state.optional.nextLesson && (
                  <button type="button" className="button full" disabled={busy} onClick={() => submit({ action: "start-optional" })}>
                    {busy ? "正在开始…" : `选修第 ${state.optional.nextLesson.number} 课 · ${state.optional.nextLesson.title}`}
                  </button>
                )}
              </section>
            )}
            {state.completed > 0 && <Link className="button full" href="/starter/review">复习词汇与语法</Link>}
            {state.completed > 0 && <Link className="button full" href={starterConceptsHref}>起步概念手册</Link>}
          </section>
        )}
      </main>
    </div>
  );
}
