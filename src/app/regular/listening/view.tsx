"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import type { RefObject } from "react";
import type { FixedListeningCard, FixedListeningPreparation, FixedListeningTranscript, FixedListeningView } from "../../../domain/fixed-listening.ts";
import { AudioControls } from "../../exercise-controls.tsx";
import { requestApi } from "../../study-api.ts";

const endpoint = "/regular-listening";
const localDate = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeZone: "Asia/Shanghai" });

function Transcript({ text, reading, zh }: FixedListeningTranscript) {
  return <div className="stack">
    <p lang="ja" style={{ whiteSpace: "pre-line" }}>{text}</p>
    <details>
      <summary>查看假名和译文</summary>
      <p lang="ja" style={{ whiteSpace: "pre-line" }}>{reading}</p>
      <p style={{ whiteSpace: "pre-line" }}>{zh}</p>
    </details>
  </div>;
}

function ReadingReview({ transcript }: { transcript: FixedListeningTranscript }) {
  if (!transcript.exercises) return <Transcript {...transcript} />;
  return <div className="stack">
    <h4>听后自查</h4>
    <ol>
      {transcript.exercises.map(({ prompt, accepted, options }) => <li key={prompt}>
        <p>{prompt}</p>
        {options && <ul>{options.map((choice) => <li key={choice}>{choice}</li>)}</ul>}
        <details>
          <summary>核对参考答案</summary>
          <p>{accepted.join("／")}</p>
        </details>
      </li>)}
    </ol>
    <details>
      <summary>查看原文</summary>
      <Transcript {...transcript} />
    </details>
  </div>;
}

function Recording({ card, onPlayed, activeAudio }: {
  card: FixedListeningCard;
  onPlayed: (id: string, at: string) => void;
  activeAudio: RefObject<HTMLAudioElement | null>;
}) {
  const [transcript, setTranscript] = useState<FixedListeningTranscript | null>(null);
  const [busy, setBusy] = useState(false);
  const [ended, setEnded] = useState(false);
  const [error, setError] = useState("");

  async function savePlayback() {
    setEnded(true);
    if (busy || card.playedAt) return;
    setBusy(true);
    setError("");
    try {
      const result = await requestApi<{ playedAt: string }>(endpoint, { materialId: card.id, version: card.version });
      onPlayed(card.id, result.playedAt);
    } catch {
      setError("暂时无法保存播放记录。");
    } finally {
      setBusy(false);
    }
  }

  async function reveal() {
    setBusy(true);
    setError("");
    const query = new URLSearchParams({ materialId: card.id, version: card.version });
    try {
      setTranscript(await requestApi<FixedListeningTranscript>(`${endpoint}?${query}`));
    } catch {
      setError("暂时无法打开文字，请稍后再试。");
    } finally {
      setBusy(false);
    }
  }

  return <article className="panel stack">
    <h3>{card.title}</h3>
    {card.playedAt && <p className="muted">首次听完 {localDate.format(new Date(card.playedAt))}</p>}
    <AudioControls src={card.audio} label={`播放「${card.title}」`} preload="none" activeAudio={activeAudio} onComplete={() => void savePlayback()} />
    {error && <p role="alert">{error}</p>}
    {ended && !card.playedAt && error && <button className="button full" type="button" disabled={busy}
      onClick={() => void savePlayback()}>重试保存</button>}
    {card.playedAt && !transcript && <button className="button full" type="button" disabled={busy}
      onClick={() => void reveal()}>{card.hasExercises ? "打开听后自查" : "显示文字"}</button>}
    {transcript && <ReadingReview transcript={transcript} />}
  </article>;
}

function PreparationCard({ card, busy, onAnswer }: { card: FixedListeningPreparation; busy: boolean;
  onAnswer: (itemId: string, optionIndex: number) => Promise<boolean> }) {
  const [quizzing, setQuizzing] = useState(false);
  const [feedback, setFeedback] = useState("");
  if (!quizzing) return <article className="panel stack">
    <h3 lang="ja">{card.form}{card.form !== card.reading && `（${card.reading}）`}</h3>
    <p>{card.meaning}</p>
    <p style={{ whiteSpace: "pre-line" }}>{card.usage}</p>
    <button className="button" type="button" onClick={() => setQuizzing(true)}>试着回答</button>
  </article>;
  return <article className="panel stack">
    <h3>{card.prompt}</h3>
    {card.options.map((option, index) => <button data-answer-option className="button full" type="button" key={option} disabled={busy}
      onClick={() => void onAnswer(card.id, index).then((correct) => {
        if (!correct) setFeedback("再想一想，也可以回看词义。");
      }).catch(() => setFeedback("暂时无法保存答案，请重试。"))}>{option}</button>)}
    {feedback && <p role="status">{feedback}</p>}
    <button className="button minimal" type="button" disabled={busy}
      onClick={() => { setFeedback(""); setQuizzing(false); }}>回看词义</button>
  </article>;
}

export function FixedListeningLibrary({ initial }: { initial: FixedListeningView }) {
  const [cards, setCards] = useState(initial.materials);
  const [preparation, setPreparation] = useState(initial.preparation ?? []);
  const [answering, setAnswering] = useState(false);
  const activeAudio = useRef<HTMLAudioElement>(null);
  const waiting = cards.filter(({ playedAt }) => !playedAt);
  const replay = cards.filter(({ playedAt }) => playedAt).sort((a, b) => a.playedAt!.localeCompare(b.playedAt!));

  function onPlayed(id: string, playedAt: string) {
    setCards((current) => current.map((card) => card.id === id ? { ...card, playedAt } : card));
  }

  async function prepare(itemId: string, optionIndex: number) {
    setAnswering(true);
    try {
      const { correct, state } = await requestApi<{ correct: boolean; state: FixedListeningView }>(
        `${endpoint}/preparation`, { itemId, optionIndex });
      if (correct) {
        setPreparation(state.preparation ?? []);
        setCards((current) => state.materials.map((card) => ({
          ...card, playedAt: card.playedAt ?? current.find((previous) => previous.id === card.id && previous.version === card.version)?.playedAt ?? null,
        })));
      }
      return correct;
    } finally {
      setAnswering(false);
    }
  }

  return <div className="app-shell">
    <header className="study-top">
      <Link className="button minimal" href="/regular">返回常规期阅读</Link>
      <h1>固定听力</h1>
    </header>
    <main className="study-main stack">
      {!cards.length && !preparation.length && <p>听力材料会随已学内容开放。</p>}
      {preparation.length > 0 && <section className="stack" aria-label="听前预习">
        <h2>听前预习</h2>
        <p>先熟悉「把包落在了教室」会用到的词。</p>
        {preparation.map((card) => <PreparationCard key={card.id} card={card} busy={answering} onAnswer={prepare} />)}
      </section>}
      {waiting.length > 0 && <section className="stack" aria-label="待听">
        <h2>待听</h2>
        {waiting.map((card) => <Recording key={card.version} card={card} onPlayed={onPlayed} activeAudio={activeAudio} />)}
      </section>}
      {replay.length > 0 && <section className="stack" aria-label="回放">
        <h2>回放</h2>
        {replay.map((card) => <Recording key={card.version} card={card} onPlayed={onPlayed} activeAudio={activeAudio} />)}
      </section>}
    </main>
  </div>;
}
