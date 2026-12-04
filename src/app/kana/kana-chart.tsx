"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { VOWELS, type KanaChartEntry, type KanaChartRow } from "../../domain/kana-chart.ts";
import styles from "./kana-chart.module.css";

type Playback = { active: string | null; play: (entry: KanaChartEntry) => void };

function shortOrigin(origin: string) {
  const [character, note] = origin.split("（", 2);
  if (note) return `${character}*`;
  return origin.includes("异说") ? "异说*" : origin;
}

function WrittenForm({ kana, origin, label }: { kana: string; origin: string; label: string }) {
  return (
    <span className={styles.form}>
      <span className={styles.glyph} lang="ja">{kana}</span>
      <span className={styles.origin} title={`${label}字源 ${origin}`}>{shortOrigin(origin)}</span>
    </span>
  );
}

function KanaCell({ entry, active, play }: Playback & { entry: KanaChartEntry }) {
  const readingLabel = entry.inputKey ? `读音 ${entry.reading}，键入 ${entry.inputKey}` : entry.reading;
  return (
    <button
      type="button"
      className={styles.cell}
      data-playing={active === entry.hiragana}
      aria-label={`播放 ${entry.hiragana}／${entry.katakana}，${readingLabel}。平假名字源 ${entry.hiraganaOrigin}，片假名字源 ${entry.katakanaOrigin}`}
      onClick={() => play(entry)}
    >
      <span className={styles.forms}>
        <WrittenForm kana={entry.hiragana} origin={entry.hiraganaOrigin} label="平假名" />
        <WrittenForm kana={entry.katakana} origin={entry.katakanaOrigin} label="片假名" />
      </span>
      <span className={styles.reading}>{entry.inputKey && "读音 "}{entry.reading}</span>
      {entry.inputKey && <span className={styles.inputKey}>键入 <kbd>{entry.inputKey}</kbd></span>}
    </button>
  );
}

function KanaTable({ id, rows, active, play }: Playback & { id: string; rows: KanaChartRow[] }) {
  return (
    <table className={styles.table} aria-labelledby={id}>
      <thead><tr><th scope="col">行</th>{VOWELS.map((vowel) => <th scope="col" key={vowel}>{vowel}</th>)}</tr></thead>
      <tbody>
        {rows.map(({ heading, cells }) => (
          <tr key={heading}>
            <th scope="row">{heading}</th>
            {cells.map((entry, index) => (
              <td className={entry ? undefined : styles.blank} key={VOWELS[index]}>
                {entry && <KanaCell entry={entry} active={active} play={play} />}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function KanaChart({ basic, marked, nasal }: { basic: KanaChartRow[]; marked: KanaChartRow[]; nasal: KanaChartEntry }) {
  const audio = useRef<HTMLAudioElement>(null);
  const attempt = useRef(0);
  const [active, setActive] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  async function play(entry: KanaChartEntry) {
    const player = audio.current;
    if (!player) return;
    const current = ++attempt.current;
    player.pause();
    player.src = entry.audio;
    setActive(entry.hiragana);
    setMessage("");
    try {
      await player.play();
    } catch {
      if (current !== attempt.current) return;
      setActive(null);
      setMessage(`「${entry.hiragana}」的音频暂时无法播放，请重试。`);
    }
  }

  return (
    <main className={styles.chart}>
      <header className={styles.header}>
        <div>
          <Link className={styles.home} href="/">返回学习</Link>
          <h1>日语五十音图</h1>
          <p className={styles.legend}>左为平假名，右为片假名，各自下方标注字源。<span>点击假名播放单音。</span></p>
        </div>
        <button type="button" className={styles.print} onClick={() => window.print()}>打印 A4</button>
      </header>

      <div className={styles.grids}>
        <section aria-labelledby="kana-basic">
          <h2 id="kana-basic">清音</h2>
          <KanaTable id="kana-basic" rows={basic} active={active} play={play} />
        </section>
        <div className={styles.additional}>
          <section aria-labelledby="kana-marked">
            <h2 id="kana-marked">浊音和半浊音</h2>
            <KanaTable id="kana-marked" rows={marked} active={active} play={play} />
            <p className={styles.note}>从对应清音加浊点或半浊点，字源栏列出基础字形的来源。</p>
            <p className={styles.note}>标准日语里，「じ／ぢ」同音，「ず／づ」同音。词语按实际拼写输入。</p>
          </section>
          <section className={styles.nasal} aria-labelledby="kana-nasal">
            <h2 id="kana-nasal">拨音</h2>
            <KanaCell entry={nasal} active={active} play={play} />
          </section>
          <p className={styles.note}>* 字源有异说。「ン」一说来自古代鼻音记号。</p>
          <p className={styles.note}>「は」作话题助词时读 <strong>wa</strong>，「へ」作方向助词时读 <strong>e</strong>。</p>
        </div>
      </div>
      <audio ref={audio} preload="none" onEnded={() => setActive(null)} />
      {message && <p className={styles.message} role="alert">{message}</p>}
    </main>
  );
}
