"use client";

import { AnswerMessage, TargetHint } from "./target-expression.tsx";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import type { N4StudyAction, N4StudyState, N4StudyStep } from "../domain/n4-study-session.ts";
import type { CourseCard, N4Example } from "../domain/n4-study.ts";
import type { ContentIssueInput } from "../domain/content-issue.ts";
import { hasJapaneseScript, parseQuestionPrompt } from "../web/question-prompt.ts";
import { AnswerForm, AudioControls, ShortcutHint, useAnswerDuration, useStudyShortcuts } from "./exercise-controls.tsx";
import { FormalMasteryDeclaration } from "./formal-mastery-declaration.tsx";
import { OutsideInputReminder } from "./outside-input-reminder.tsx";
import { InlineJapaneseText, QuestionPromptHeader } from "./question-prompt-view.tsx";
import { ReportContentIssue, useReportAnswer } from "./report-content-issue.tsx";
import styles from "./starter-view.module.css";
import { requestApi } from "./study-api.ts";

const cardLabels = { vocabulary: "词汇", grammar: "语法", contrast: "辨析", scene: "场景听读", kanji: "汉字・读音" };
const questionKindLabels = { reading: "读音", choice: "辨义", text: "练习" };
const priorityLabels = { high: "重点", normal: "", low: "低优先" };

export function courseStepAdvanceLabel(step: N4StudyStep, hasNextStep: boolean) {
  if (!hasNextStep) return "完成";
  return step.kind === "card" && step.startsPractice ? "开始练习" : "继续";
}

function ExampleText({ example }: { example: N4Example }) {
  return (
    <div className="example-block">
      <p className="example-ja" lang="ja">{example.text}</p>
      {example.reading !== example.text && <p className="example-reading" lang="ja">{example.reading}</p>}
      <p className="example-meaning">{example.meaning}</p>
    </div>
  );
}

function Card({ card, activeAudio, textOnly }: { card: CourseCard; activeAudio: RefObject<HTMLAudioElement | null>; textOnly: boolean }) {
  const scene = card.kind === "scene";
  const sceneAudio = scene ? card.examples.flatMap(({ audio }) => audio ? [audio] : []) : [];
  return <>
    {card.audio && <AudioControls src={card.audio} label="播放读音" preload="none" primary shortcutHint="R" activeAudio={activeAudio} />}
    <p className="card-explanation"><InlineJapaneseText text={card.explanation} /></p>
    {card.zhTrap && (
      <aside className="zh-trap-callout" aria-label="中日词义提醒">
        <p className="zh-trap-title">中日词义提醒</p>
        <p><InlineJapaneseText text={card.zhTrap} /></p>
      </aside>
    )}
    {sceneAudio.length > 0 && <AudioControls src={sceneAudio} label="播放整段" preload="none" primary shortcutHint="R" activeAudio={activeAudio} />}
    {scene
      ? <details open={textOnly || undefined}>
          <summary>查看原文、假名和译文</summary>
          <ol className={styles.examples}>
            {card.examples.map((example, index) => <li key={index} className="stack">
              {example.role && <p className="muted">{example.role}</p>}
              <ExampleText example={example} />
            </li>)}
          </ol>
        </details>
      : card.examples.length > 0 && <ul className={styles.examples} aria-label={card.kind === "kanji" ? "例词" : "例句"}>
          {card.examples.map((example, index) => <li key={index} className="stack">
            <ExampleText example={example} />
            {example.audio && <AudioControls src={example.audio} label="播放例句" preload="none" activeAudio={activeAudio} />}
          </li>)}
        </ul>}
  </>;
}

function Question({ step, review, disabled, answer, activeAudio, onDraft, submittedAnswer }: {
  review: boolean;
  step: Extract<N4StudyStep, { kind: "question" }>;
  disabled: boolean;
  answer: (answer?: string) => void;
  activeAudio: RefObject<HTMLAudioElement | null>;
  onDraft: (value: string) => void;
  submittedAnswer?: string;
}) {
  const { question, feedback } = step;
  const canContinue = feedback?.correct || Boolean(feedback?.accepted);
  const parsed = parseQuestionPrompt(question.prompt);
  const inputInstruction = parsed.hero
    ? parsed.instruction
    : question.inputFormat === "letter-order" ? "按顺序输入字母" : "键入答案";

  return <>
    <QuestionPromptHeader parsed={parsed} hint={question.hint} promptId={parsed.hero ? undefined : "n4-study-prompt"} />
    {question.targetExpression && !canContinue && <TargetHint review={review} />}
    {question.audio && <AudioControls src={question.audio} label="播放录音" preload="none" primary shortcutHint="R" activeAudio={activeAudio} />}
    {question.audioClips?.length
      ? <AudioControls src={question.audioClips.map(({ audio }) => audio)} label="重听整段" preload="none" primary shortcutHint="R" activeAudio={activeAudio} />
      : null}
    {question.audioClips?.length ? <details>
      <summary>分句重听</summary>
      <ol className={styles.examples}>
        {question.audioClips.map(({ audio, role }, index) => <li key={audio}>
          <AudioControls src={audio} label={`播放第 ${index + 1} 句${role ? `（${role}）` : ""}`} preload="none" activeAudio={activeAudio} />
        </li>)}
      </ol>
    </details> : null}
    {canContinue ? (
      submittedAnswer !== undefined && (
        <dl className="submitted-answer">
          <div>
            <dt>你的作答</dt>
            <dd lang={question.kind !== "choice" && question.inputFormat !== "letter-order" ? "ja" : undefined}>
              {submittedAnswer || "（未作答）"}
            </dd>
          </div>
        </dl>
      )
    ) : question.kind === "choice" ? <>
      {parsed.hero && <p className="question-prompt" id="n4-study-prompt"><InlineJapaneseText text={parsed.instruction} /></p>}
      <div className="stack" role="group" aria-labelledby="n4-study-prompt">
        {question.options?.map((option, index) => <button data-answer-option className="button full choice-button" key={option} type="button"
          lang={hasJapaneseScript(option) ? "ja" : undefined}
          disabled={disabled} onClick={() => answer(option)}>
          {index < 4 && <ShortcutHint keys={String(index + 1)} />}
          <span>{option}</span>
        </button>)}
      </div>
      <div className="study-actions">
        <button className="button minimal" type="button" disabled={disabled} onClick={() => answer()}>不知道</button>
      </div>
    </> : (
      <AnswerForm consonantHint={question.consonantHint}
        instruction={inputInstruction} busy={disabled} onAnswer={answer} onDraft={onDraft}
        inputFormat={question.inputFormat} showInputGuide={question.kind === "reading"} />
    )}
    {feedback && <div role="status" className="stack">
      <AnswerMessage target={question.targetExpression} feedback={feedback} revealed={Boolean(feedback.accepted)} />
      {feedback.accepted && (
        <p>{question.targetExpression ? "本题目标" : "参考答案"} · <span lang={question.kind !== "choice" && question.inputFormat !== "letter-order" ? "ja" : undefined}>
          {feedback.accepted.join("／")}
        </span></p>
      )}
    </div>}
  </>;
}

export function CourseStepSection({
  level, session, textOnly, disabled, busy, submittedAnswer, reportInput, activeAudio, headingRef,
  onAnswer, onDraft, onReveal, onNext, onDeclare,
}: {
  level: "N1" | "N2" | "N3" | "N4" | "review";
  session: NonNullable<N4StudyState["session"]>;
  textOnly: boolean;
  disabled: boolean;
  busy: boolean;
  submittedAnswer?: string;
  reportInput?: ContentIssueInput;
  activeAudio: RefObject<HTMLAudioElement | null>;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onAnswer: (value?: string) => void;
  onDraft: (value: string) => void;
  onReveal: () => void;
  onNext: () => void;
  onDeclare: () => void;
}) {
  const { step } = session;
  const mixed = level === "review";
  const feedback = step.kind === "question" ? step.feedback : undefined;
  const canContinue = step.kind === "card" || feedback?.correct || Boolean(feedback?.accepted);
  const advanceLabel = courseStepAdvanceLabel(step, session.cursor + 1 < session.total);
  const choiceOptions = step.kind === "question" && !canContinue && step.question.kind === "choice"
    ? (step.question.options ?? []) : [];
  const hasPrimaryAudio = step.kind === "card"
    ? Boolean(step.card.audio) || (step.card.kind === "scene" && step.card.examples.some(({ audio }) => Boolean(audio)))
    : Boolean(step.question.audio) || Boolean(step.question.audioClips?.length);

  useStudyShortcuts({
    enabled: !disabled,
    canAdvance: canContinue,
    optionCount: choiceOptions.length,
    canReplayAudio: hasPrimaryAudio,
    onAdvance: onNext,
    onChoice: (index) => {
      const option = choiceOptions[index];
      if (option !== undefined) onAnswer(option);
    },
  });

  if (step.kind === "card") {
    const isKanji = step.card.kind === "kanji";
    const isJapaneseTitle = step.card.kind === "vocabulary" || isKanji || hasJapaneseScript(step.card.title);
    const kindLabel = textOnly && step.card.kind === "scene" ? "场景阅读" : cardLabels[step.card.kind];
    const priority = step.card.importance ? priorityLabels[step.card.importance] : "";
    return <>
      <section className="panel stack" key={step.id}>
        <div className="card-meta">
          <span>{step.reviewPreview ? "复习回顾" : session.title}</span>
          <span>·</span>
          <span>{kindLabel}</span>
          {priority && <span className="course-badge" data-priority={step.card.importance}>{priority}</span>}
        </div>
        <div className="card-header">
          <h2 ref={headingRef} tabIndex={-1}
            className={isKanji ? "card-headword-kanji" : "card-headword"}
            lang={isJapaneseTitle ? "ja" : undefined}>
            {step.card.title}
          </h2>
          {step.card.reading && step.card.reading !== step.card.title && (
            <p className="card-reading" lang="ja">{step.card.reading}</p>
          )}
        </div>
        <Card card={step.card} activeAudio={activeAudio} textOnly={textOnly} />
        <button className="button primary full" type="button" disabled={disabled} onClick={onNext}>
          {advanceLabel}<ShortcutHint keys="Enter" />
        </button>
      </section>
      <div className="study-card-footer">
        {step.canDeclareMastered && <FormalMasteryDeclaration disabled={disabled} onDeclare={onDeclare} />}
        <ReportContentIssue key={step.id} location={{ scope: level, sessionId: session.id, stepId: step.id }} busy={busy} input={reportInput} />
      </div>
    </>;
  }

  const contextLabel = mixed ? step.question.level : session.title;
  const modeLabel = session.mode === "review" ? "到期复习" : questionKindLabels[step.question.kind];
  return <>
    <section className="panel stack" key={step.id}>
      <div className="card-meta">
        {contextLabel && <><span>{contextLabel}</span><span>·</span></>}
        <span>{modeLabel}</span>
      </div>
      <h2 ref={headingRef} tabIndex={-1} className="sr-only">{contextLabel ? `${contextLabel} · ${modeLabel}` : modeLabel}</h2>
      <Question step={step} review={session.mode === "review"} disabled={disabled} answer={onAnswer} activeAudio={activeAudio} onDraft={onDraft}
        submittedAnswer={submittedAnswer} />
      {feedback && !feedback.correct && !feedback.accepted && (
        <button className="button full" type="button" disabled={disabled} onClick={onReveal}>查看参考答案</button>
      )}
      {canContinue && (
        <div className="study-actions">
          <button className="button primary full" type="button" disabled={disabled} onClick={onNext}>
            {advanceLabel}<ShortcutHint keys="Enter" />
          </button>
        </div>
      )}
    </section>
    <div className="study-card-footer">
      <ReportContentIssue key={step.id} location={{ scope: level, sessionId: session.id, stepId: step.id }} busy={busy} input={reportInput} />
    </div>
  </>;
}

export function CourseList({ state, disabled, advanced, start }: {
  state: N4StudyState; disabled: boolean; advanced: boolean; start: (lessonId: string) => void;
}) {
  const core = state.modules.filter(({ elective }) => !elective);
  const total = core.reduce((sum, { lessons }) => sum + lessons.length, 0);
  const completed = core.reduce((sum, { lessons }) => sum + lessons.filter(({ status }) => status === "done").length, 0);
  const newStudy = state.newStudy;
  const hasNewItems = !newStudy || newStudy.nextLessonSize <= newStudy.remaining;
  const hasTime = newStudy?.timeAvailable !== false;
  return <section className="panel stack" aria-label="课程目录">
    <h2>课程目录</h2>
    <p aria-live="polite">{advanced ? "核心课已完成" : "已完成"} {completed} / {total} 课</p>
    {advanced && <Link href="/settings#advanced-electives-help">选修词汇设置</Link>}
    {newStudy && !hasNewItems && <p role="status">今日还能安排 {newStudy.remaining} 项新学，这课需要 {newStudy.nextLessonSize} 项，明天可以继续。</p>}
    {!hasTime && <p role="status">{newStudy?.continuing
      ? "这节课已暂停，进度已保存。下次有可用学习时间时可以继续。"
      : "今天的学习时间已安排，明天可以开始新课。"}</p>}
    {state.modules.map(({ id, title, lessons }) => {
      const done = lessons.filter(({ status }) => status === "done").length;
      const active = lessons.some(({ status }) => status === "ready");
      return <details key={id} open={active || undefined}>
        <summary>{title} · {done} / {lessons.length} 课</summary>
        <ol className="stack">
          {lessons.map(({ id, title, status }) => <li key={id}>
            {status === "ready"
              ? <button className="button primary full" type="button" disabled={disabled || !hasNewItems || !hasTime}
                  onClick={() => start(id)}>{newStudy?.continuing ? "继续" : "开始"}「{title}」</button>
              : <p>{title} <span className="muted">· {status === "done" ? "已完成" : "待开放"}</span></p>}
          </li>)}
        </ol>
      </details>;
    })}
  </section>;
}

export function ReviewPanel({ state, mixed, reviewCompleted, heading, disabled, submit }: {
  state: N4StudyState; mixed: boolean; reviewCompleted: boolean; heading: RefObject<HTMLHeadingElement | null>;
  disabled: boolean; submit: (action: N4StudyAction) => void;
}) {
  const completedToday = mixed && state.reviewCompletedToday && state.due === 0;
  const title = completedToday ? "今日复习已完成" : reviewCompleted ? "本轮复习完成" : "到期复习";
  return <section className="panel stack">
    <h2 className={styles.reviewHeading} ref={heading} tabIndex={-1}>{title}</h2>
    {!mixed ? <Link className="button primary full" href="/review">查看今日复习</Link> : <>
      {state.due > 0 && <button className="button primary full" type="button" disabled={disabled}
        onClick={() => void submit({ action: "review" })}>开始复习 · {state.due} 项</button>}
      {!completedToday && state.due === 0 && <p className="muted">
        {state.outstandingDue ? `还有 ${state.outstandingDue} 项到期，将在后续每日计划中继续安排。` : "当前没有待安排的到期复习。"}
      </p>}
      {state.extraReviewAvailable && <button className="button full" type="button" disabled={disabled}
        onClick={() => void submit({ action: "extra-review" })}>再练一组</button>}
      {!completedToday && Boolean(state.lowImportanceDue) && <p className="muted">含 {state.lowImportanceDue} 项低优先内容。</p>}
      {state.due > 0 && (state.outstandingDue ?? 0) > state.due && <p className="muted">
        另有 {(state.outstandingDue ?? 0) - state.due} 项到期，将在后续每日计划中继续安排。
      </p>}
    </>}
    {(completedToday || reviewCompleted) && <OutsideInputReminder />}
  </section>;
}

export function CourseStudyView({ level }: { level: "N1" | "N2" | "N3" | "N4" | "review" }) {
  const mixed = level === "review";
  const textOnly = level !== "N4" && !mixed;
  const endpoint: `/${string}` = mixed ? "/formal-review" : `/${level.toLowerCase()}-study`;
  const title = mixed ? "今日复习" : `${level} ${textOnly ? "文字课程" : "课程"}`;
  const [state, setState] = useState<N4StudyState | null>(null);
  const [failure, setFailure] = useState<{ message: string; retry?: N4StudyAction } | null>(null);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [answerCount, setAnswerCount] = useState(0);
  const [reviewCompleted, setReviewCompleted] = useState(false);
  const request = useRef<AbortController | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const activeAudio = useRef<HTMLAudioElement>(null);
  const session = state?.session;
  const step = session?.step;
  const section = step?.id ?? state?.phase;
  const questionId = step?.kind === "question" ? step.id : undefined;
  const { input: reportInput, onDraft, recordSubmitted, clearInput } = useReportAnswer(questionId);
  const feedback = step?.kind === "question" ? step.feedback : undefined;
  const disabled = busy || Boolean(failure?.retry);
  const elapsed = useAnswerDuration(step ? `${step.id}:${answerCount}:${Boolean(feedback?.accepted)}` : undefined, !disabled);

  useEffect(() => {
    const controller = new AbortController();
    void requestApi<N4StudyState>(endpoint, undefined, controller.signal)
      .then((result) => { if (!controller.signal.aborted) setState(result); })
      .catch((error: Error) => { if (!controller.signal.aborted) setFailure({ message: error.message }); });
    return () => controller.abort();
  }, [endpoint, reload]);

  useEffect(() => () => request.current?.abort(), []);

  useEffect(() => {
    if (section) heading.current?.focus();
  }, [section]);

  const submit = useCallback(async (action: N4StudyAction) => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setFailure(null);
    try {
      const result = await requestApi<N4StudyState>(endpoint, action, controller.signal);
      if (controller.signal.aborted) return;
      setState(result);
      if (result.session) setReviewCompleted(false);
      else if (action.action === "next" && session?.mode === "review") setReviewCompleted(true);
      if (action.action === "answer") {
        recordSubmitted(action.stepId, action.answer);
        setAnswerCount((count) => count + 1);
      }
    } catch (error) {
      if (!controller.signal.aborted) setFailure({ message: error instanceof Error ? error.message : "暂时无法提交。", retry: action });
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }, [endpoint, recordSubmitted, session?.mode]);

  const sessionId = session?.id;
  const answer = useCallback((value = "") => {
    if (!disabled && sessionId && questionId) void submit({ action: "answer", sessionId, stepId: questionId,
      attemptId: crypto.randomUUID(), answer: value, elapsedMs: elapsed(), timing: "foreground" });
  }, [disabled, elapsed, questionId, sessionId, submit]);

  const retry = failure?.retry;
  return <div className="app-shell">
    <header className={`study-top ${styles.top}`}>
      <Link className="button minimal" href="/">返回今日</Link>
      <h1>{title}</h1>
      {session && <span>第 {session.cursor + 1} / {session.total} 步</span>}
    </header>
    <main className={`study-main ${styles.main}${textOnly ? " text-course" : ""}`} aria-busy={busy}>
      {!state && !failure && <p className="muted" role="status">正在加载课程…</p>}
      {failure && <section className="panel stack">
        <p className="error-message" role="alert">{failure.message}</p>
        {retry && <button className="button full" type="button" disabled={busy} onClick={() => void submit(retry)}>重试提交</button>}
        <button className="button full" type="button" disabled={busy} onClick={() => {
          clearInput();
          setState(null);
          setFailure(null);
          setReload((version) => version + 1);
        }}>重新加载</button>
      </section>}
      {state?.phase === "locked" && <section className="panel stack">
        <h2 ref={heading} tabIndex={-1}>{mixed ? "正式课程复习暂未开放" : textOnly ? `${level} 课程暂未开放` : "完成 N5 正式日课后开放 N4"}</h2>
        <Link className="button full" href="/">返回今日</Link>
      </section>}
      {session && step && <CourseStepSection
        level={level}
        session={session}
        textOnly={textOnly}
        disabled={disabled}
        busy={busy}
        submittedAnswer={reportInput?.submitted}
        reportInput={reportInput}
        activeAudio={activeAudio}
        headingRef={heading}
        onAnswer={answer}
        onDraft={onDraft}
        onReveal={() => void submit({ action: "reveal", sessionId: session.id, stepId: step.id, foregroundMs: elapsed() })}
        onNext={() => void submit({ action: "next", sessionId: session.id, stepId: step.id, foregroundMs: elapsed() })}
        onDeclare={() => void submit({ action: "declare", sessionId: session.id, stepId: step.id, foregroundMs: elapsed() })}
      />}
      {state && !session && state.phase !== "locked" && <>
        <ReviewPanel state={state} mixed={mixed} reviewCompleted={reviewCompleted} heading={heading}
          disabled={disabled} submit={submit} />
        {!mixed && <CourseList state={state} disabled={disabled} advanced={level === "N1" || level === "N2"}
          start={(lessonId) => void submit({ action: "start", lessonId })} />}
        {textOnly && <p><Link className="button minimal" href="/about#course-sources">课程来源与许可</Link></p>}
      </>}
    </main>
  </div>;
}
