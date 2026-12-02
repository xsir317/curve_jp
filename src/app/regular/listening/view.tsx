"use client";

import Link from "next/link";
import { useState } from "react";
import type { FixedListeningCard, FixedListeningTranscript } from "../../../domain/fixed-listening.ts";
import { requestApi } from "../../study-api.ts";

const endpoint = "/api/regular-listening";
const localDate = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeZone: "Asia/Shanghai" });

function Recording({ card, onPlayed }: { card: FixedListeningCard; onPlayed: (id: string, at: string) => void }) {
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
      setTranscript(await requestApi<FixedListeningTranscript>(endpoint + "?" + query.toString()));
    } catch {
      setError("暂时无法打开文字，请稍后再试。");
    } finally {
      setBusy(false);
    }
  }

  return <article className="panel stack">
    <h3>{card.title}</h3>
    {card.playedAt && <p className="muted">首次听完 {localDate.format(new Date(card.playedAt))}</p>}
    <audio controls preload="none" aria-label={"播放「" + card.title + "」"} src={card.audio} onEnded={() => void savePlayback()} />
    {error && <p role="alert">{error}</p>}
    {ended && !card.playedAt && error && <button className="button full" type="button" disabled={busy}
      onClick={() => void savePlayback()}>重试保存</button>}
    {card.playedAt && !transcript && <button className="button full" type="button" disabled={busy}
      onClick={() => void reveal()}>显示文字</button>}
    {transcript && <div className="stack">
      <p lang="ja" style={{ whiteSpace: "pre-line" }}>{transcript.text}</p>
      <details>
        <summary>查看假名和译文</summary>
        <p lang="ja" style={{ whiteSpace: "pre-line" }}>{transcript.reading}</p>
        <p style={{ whiteSpace: "pre-line" }}>{transcript.zh}</p>
      </details>
    </div>}
  </article>;
}

export function FixedListeningLibrary({ initial }: { initial: FixedListeningCard[] }) {
  const [cards, setCards] = useState(initial);
  const waiting = cards.filter(({ playedAt }) => !playedAt);
  const replay = cards.filter(({ playedAt }) => playedAt).sort((a, b) => a.playedAt!.localeCompare(b.playedAt!));

  function onPlayed(id: string, playedAt: string) {
    setCards((current) => current.map((card) => card.id === id ? { ...card, playedAt } : card));
  }

  return <div className="app-shell">
    <header className="study-top">
      <Link className="button minimal" href="/regular">返回常规期阅读</Link>
      <h1>固定听力</h1>
    </header>
    <main className="study-main stack">
      {!cards.length && <p>听力材料会随已学内容开放。</p>}
      {waiting.length > 0 && <section className="stack" aria-label="待听">
        <h2>待听</h2>
        {waiting.map((card) => <Recording key={card.version} card={card} onPlayed={onPlayed} />)}
      </section>}
      {replay.length > 0 && <section className="stack" aria-label="回放">
        <h2>回放</h2>
        {replay.map((card) => <Recording key={card.version} card={card} onPlayed={onPlayed} />)}
      </section>}
    </main>
  </div>;
}
