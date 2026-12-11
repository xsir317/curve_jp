"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { foregroundStudyClock } from "../web/foreground-study-clock.ts";
import { bindJapaneseInput } from "../web/japanese-input.ts";
import { InlineJapaneseText } from "./question-prompt-view.tsx";

export function useAnswerDuration(attempt: string | number | undefined, enabled = true) {
  const timer = useRef<{ key: string | number; clock: ReturnType<typeof foregroundStudyClock> } | null>(null);
  useEffect(() => {
    if (attempt === undefined) {
      timer.current = null;
      return;
    }
    if (timer.current?.key !== attempt) timer.current = { key: attempt, clock: foregroundStudyClock(() => performance.now()) };
    const { clock } = timer.current;
    if (!enabled) return;
    const sync = () => clock.setActive(document.visibilityState === "visible" && document.hasFocus());
    const pause = () => clock.setActive(false);
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("focus", sync);
    window.addEventListener("blur", pause);
    window.addEventListener("pageshow", sync);
    window.addEventListener("pagehide", pause);
    sync();
    return () => {
      pause();
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("focus", sync);
      window.removeEventListener("blur", pause);
      window.removeEventListener("pageshow", sync);
      window.removeEventListener("pagehide", pause);
    };
  }, [attempt, enabled]);
  return useCallback(() => timer.current?.clock.elapsed() ?? 0, []);
}

export function AudioControls({ src, autoPlay = false, label = "播放", preload = "auto", activeAudio, onComplete }: {
  src: string | readonly string[];
  autoPlay?: boolean;
  label?: string;
  preload?: "none" | "auto";
  activeAudio?: RefObject<HTMLAudioElement | null>;
  onComplete?: () => void;
}) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const attempt = useRef(0);
  const playingIndex = useRef(0);
  const [message, setMessage] = useState("");

  const play = useCallback(async (rate: number, index = 0) => {
    const audio = audioRef.current;
    const source = typeof src === "string" ? src : src[index];
    if (!audio || !source) return;
    const currentAttempt = ++attempt.current;
    setMessage("");
    try {
      if (activeAudio) {
        if (activeAudio.current !== audio) activeAudio.current?.pause();
        activeAudio.current = audio;
      }
      audio.pause();
      if (audio.getAttribute("src") !== source) audio.src = source;
      playingIndex.current = index;
      audio.currentTime = 0;
      audio.playbackRate = rate;
      await audio.play();
    } catch (error) {
      if (currentAttempt !== attempt.current || (activeAudio && activeAudio.current !== audio)) return;
      setMessage(error instanceof DOMException && error.name === "NotAllowedError"
        ? "请点播放来听录音。"
        : "这段音频暂时无法播放，请再试一次。");
    }
  }, [activeAudio, src]);

  useEffect(() => {
    const audio = audioRef.current;
    if (autoPlay) void play(1);
    return () => {
      attempt.current++;
      audio?.pause();
      if (activeAudio && activeAudio.current === audio) activeAudio.current = null;
    };
  }, [activeAudio, autoPlay, play]);

  return (
    <div className="audio-controls">
      <audio ref={audioRef} src={typeof src === "string" ? src : src[0]} preload={preload}
        onError={() => setMessage("这段音频暂时无法加载。")}
        onEnded={({ currentTarget }) => {
          if (typeof src !== "string" && playingIndex.current + 1 < src.length) {
            void play(currentTarget.playbackRate, playingIndex.current + 1);
          } else {
            onComplete?.();
          }
        }} />
      <button className="button borderless" type="button" onClick={() => void play(1)}>{autoPlay ? "再听一次" : label}</button>
      <button className="button" type="button" aria-label={`慢速${label}`} onClick={() => void play(0.75)}>慢速</button>
      {message && <p className="audio-caption muted" role="status">{message}</p>}
    </div>
  );
}

export function AnswerForm({ instruction, busy, onAnswer, onDraft, allowClear = false, script, showInputGuide = true, inputFormat, result }: {
  instruction: string;
  busy: boolean;
  onAnswer: (answer?: string, kana?: string) => void;
  onDraft?: (value: string) => void;
  allowClear?: boolean;
  script?: "katakana";
  showInputGuide?: boolean;
  inputFormat?: "letter-order";
  result?: {
    correct: boolean;
    kana?: string;
    details: ReactNode;
    continueLabel: string;
    onContinue: () => void;
  };
}) {
  const form = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const preview = useRef<HTMLSpanElement>(null);
  const continueButton = useRef<HTMLButtonElement>(null);
  const [hasInput, setHasInput] = useState(false);
  const answered = Boolean(result);
  const letterOrder = inputFormat === "letter-order";

  useEffect(() => {
    if (letterOrder || answered || !form.current || !input.current || !preview.current) return;
    return bindJapaneseInput({
      form: form.current,
      input: input.current,
      preview: preview.current,
      script,
      onSubmit: ({ raw, kana }) => onAnswer(raw, kana),
    });
  }, [letterOrder, answered, onAnswer, script]);

  useEffect(() => {
    if (answered) continueButton.current?.focus({ preventScroll: true });
  }, [answered]);

  const smallKana = script === "katakana" ? { a: "ァ", ya: "ャ", tsu: "ッ" } : { a: "ぁ", ya: "ゃ", tsu: "っ" };
  const answerInput = <input
    className="answer-input"
    id="lesson-answer"
    ref={input}
    onInput={allowClear || onDraft ? (event) => {
      const value = event.currentTarget.value;
      if (allowClear) setHasInput(value.length > 0);
      onDraft?.(value);
    } : undefined}
    type="text"
    lang={letterOrder ? "en" : "ja"}
    enterKeyHint="done"
    inputMode="text"
    autoComplete="off"
    autoCorrect="off"
    autoCapitalize={letterOrder ? "characters" : "none"}
    spellCheck={false}
    data-result={result ? (result.correct ? "correct" : "incorrect") : undefined}
    aria-describedby={result ? "lesson-answer-feedback" : undefined}
    readOnly={busy || answered}
  />;

  function clearAnswer() {
    const field = input.current;
    if (!field || busy || answered) return;
    field.value = "";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    field.focus();
  }

  return (
    <form className="answer-form" ref={form} onSubmit={(event) => {
      event.preventDefault();
      const raw = input.current?.value;
      if (letterOrder && !busy && !answered && raw?.trim()) onAnswer(raw);
    }} onKeyDown={(event) => {
      if (letterOrder && event.key === "Enter" && event.repeat) event.preventDefault();
    }}>
      <div className="answer-prompt-row">
        <label className="question-prompt" htmlFor="lesson-answer"><InlineJapaneseText text={instruction} /></label>
        {!letterOrder && showInputGuide && (
          <details className="answer-input-guide">
            <summary>小假名怎么输入？</summary>
            <p>
              用日语输入法的罗马字布局，或直接在答题框键入。单独输入小假名时，先按 <kbd>x</kbd> 或小写 <kbd>l</kbd>。
              例如 <kbd>xa</kbd> 或 <kbd>la</kbd> 输入<span lang="ja">「{smallKana.a}」</span>，<kbd>xya</kbd> 或 <kbd>lya</kbd> 输入<span lang="ja">「{smallKana.ya}」</span>。
            </p>
            <p>
              小<span lang="ja">「{smallKana.tsu}」</span>可以用 <kbd>xtu</kbd> 或 <kbd>ltu</kbd> 输入。在常见词里也可以把后面开头的辅音键按两次。
            </p>
            {script === "katakana" && <p>长音符号<span lang="ja">「ー」</span>可以用 <kbd>-</kbd> 输入，例如 <kbd>su-pa-</kbd> 输入<span lang="ja">「スーパー」</span>。</p>}
          </details>
        )}
      </div>
      {allowClear ? <div className="answer-input-row">
        {answerInput}
        {hasInput && !answered && <button className="button minimal answer-clear" type="button" aria-label="清空答案"
          disabled={busy} onClick={clearAnswer}>×</button>}
      </div> : answerInput}
      {result ? (
        <>
          {!letterOrder && result.kana && <span className="input-preview" key="submitted" lang="ja">{result.kana}</span>}
          <div id="lesson-answer-feedback">{result.details}</div>
          <div className="study-actions">
            <button className="button primary" ref={continueButton} type="button" onClick={result.onContinue}
              onKeyDown={(event) => { if (event.key === "Enter" && event.repeat) event.preventDefault(); }}>
              {result.continueLabel}
            </button>
          </div>
        </>
      ) : (
        <>
          {!letterOrder && <span className="input-preview" key="preview" ref={preview} lang="ja" aria-hidden="true" />}
          <div className="study-actions">
            <button className="button" type="button" disabled={busy} onClick={() => onAnswer()}>不知道</button>
            <button className="button primary" type="submit" disabled={busy}>{busy ? "正在确认…" : "确认"}</button>
          </div>
        </>
      )}
    </form>
  );
}
