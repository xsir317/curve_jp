"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { foregroundStudyClock } from "../web/foreground-study-clock.ts";
import { bindJapaneseInput } from "../web/japanese-input.ts";
import { focusDesktopStudyAnswer, resolveStudyShortcut, triggerPrimaryAudioReplay } from "../web/study-shortcuts.ts";
import { InlineJapaneseText } from "./question-prompt-view.tsx";

export function ShortcutHint({ keys }: { keys: string }) {
  return <span className="shortcut-hint" aria-hidden="true">{keys}</span>;
}

export function useStudyShortcuts({
  enabled = true,
  canAdvance = false,
  optionCount = 0,
  canReplayAudio = false,
  onAdvance,
  onChoice,
  onReplay,
}: {
  enabled?: boolean;
  canAdvance?: boolean;
  optionCount?: number;
  canReplayAudio?: boolean;
  onAdvance?: () => void;
  onChoice?: (index: number) => void;
  onReplay?: () => void;
}) {
  useEffect(() => {
    if (!enabled) return;
    function onKeyDown(event: KeyboardEvent) {
      const action = resolveStudyShortcut(event, { canAdvance, optionCount, canReplayAudio });
      if (!action) return;
      if (action.type === "advance" && onAdvance) {
        event.preventDefault();
        onAdvance();
      } else if (action.type === "choice" && onChoice) {
        event.preventDefault();
        onChoice(action.index);
      } else if (action.type === "replay") {
        event.preventDefault();
        if (onReplay) onReplay();
        else triggerPrimaryAudioReplay();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canAdvance, canReplayAudio, enabled, onAdvance, onChoice, onReplay, optionCount]);
}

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

export function AudioControls({ src, autoPlay = false, label = "播放", preload = "auto", activeAudio, onComplete, primary = false, shortcutHint }: {
  src: string | readonly string[];
  autoPlay?: boolean;
  label?: string;
  preload?: "none" | "auto";
  activeAudio?: RefObject<HTMLAudioElement | null>;
  onComplete?: () => void;
  primary?: boolean;
  shortcutHint?: string;
}) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const attempt = useRef(0);
  const playingIndex = useRef(0);
  const switching = useRef(false);
  const [message, setMessage] = useState("");
  const [playingMode, setPlayingMode] = useState<"normal" | "slow" | null>(null);

  const play = useCallback(async (rate: number, index = 0, toggle = false) => {
    const audio = audioRef.current;
    const source = typeof src === "string" ? src : src[index];
    if (!audio || !source) return;
    const mode = rate < 1 ? "slow" : "normal";
    if (toggle && !audio.paused && !audio.ended && playingMode === mode) {
      attempt.current++;
      switching.current = false;
      audio.pause();
      setPlayingMode(null);
      return;
    }
    const currentAttempt = ++attempt.current;
    setMessage("");
    switching.current = true;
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
      if (currentAttempt === attempt.current) setPlayingMode(mode);
    } catch (error) {
      if (currentAttempt !== attempt.current || (activeAudio && activeAudio.current !== audio)) return;
      setPlayingMode(null);
      setMessage(error instanceof DOMException && error.name === "NotAllowedError"
        ? "请点播放来听录音。"
        : "这段音频暂时无法播放，请再试一次。");
    } finally {
      if (currentAttempt === attempt.current) switching.current = false;
    }
  }, [activeAudio, playingMode, src]);

  useEffect(() => {
    const audio = audioRef.current;
    if (autoPlay) void play(1);
    return () => {
      attempt.current++;
      switching.current = false;
      audio?.pause();
      if (activeAudio && activeAudio.current === audio) activeAudio.current = null;
    };
    // Only trigger autoPlay on source or autoPlay change, not playingMode toggles.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeAudio, autoPlay, src]);

  const normalPlaying = playingMode === "normal";
  const slowPlaying = playingMode === "slow";
  const normalLabel = autoPlay ? "再听一次" : label;

  return (
    <div className="audio-controls">
      <audio ref={audioRef} src={typeof src === "string" ? src : src[0]} preload={preload}
        onPlay={({ currentTarget }) => setPlayingMode(currentTarget.playbackRate < 1 ? "slow" : "normal")}
        onPause={() => { if (!switching.current) setPlayingMode(null); }}
        onError={() => {
          switching.current = false;
          setPlayingMode(null);
          setMessage("这段音频暂时无法加载。");
        }}
        onEnded={({ currentTarget }) => {
          if (typeof src !== "string" && playingIndex.current + 1 < src.length) {
            void play(currentTarget.playbackRate, playingIndex.current + 1);
          } else {
            setPlayingMode(null);
            onComplete?.();
          }
        }} />
      <button className="button borderless" type="button"
        aria-pressed={normalPlaying}
        aria-label={normalPlaying ? `暂停${normalLabel}` : normalLabel}
        data-primary-audio={primary || autoPlay || Boolean(shortcutHint) ? "true" : undefined}
        onClick={() => void play(1, 0, true)}>
        <span className="audio-icon" aria-hidden="true">{normalPlaying ? "⏸" : "▶"}</span>
        <span>{normalPlaying ? "暂停" : normalLabel}</span>
        {shortcutHint && <ShortcutHint keys={shortcutHint} />}
      </button>
      <button className="button" type="button"
        aria-pressed={slowPlaying}
        aria-label={slowPlaying ? `暂停慢速${label}` : `慢速${label}`}
        onClick={() => void play(0.75, 0, true)}>
        <span className="audio-icon" aria-hidden="true">{slowPlaying ? "⏸" : "▶"}</span>
        <span>{slowPlaying ? "暂停" : "慢速"}</span>
      </button>
      {message && <p className="audio-caption muted" role="status">{message}</p>}
    </div>
  );
}

function ConsonantGuide() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    try {
      const key = "curve.consonant-guide.v2.seen";
      if (!localStorage.getItem(key)) {
        setVisible(true);
        localStorage.setItem(key, "1");
      }
    } catch {
      // The accessible description remains available without browser storage.
    }
  }, []);
  return <p id="consonant-guide" className={visible ? "field-note" : "sr-only"}>
    灰色字母提示罗马字的首字母和后续辅音。请填写完整答案。
  </p>;
}

export function AnswerForm({ instruction, consonantHint, busy, onAnswer, onDraft, allowClear = false, script, showInputGuide = true, inputFormat, result }: {
  instruction: string;
  consonantHint?: string;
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
  const guide = useRef<HTMLSpanElement>(null);
  const preview = useRef<HTMLSpanElement>(null);
  const continueButton = useRef<HTMLButtonElement>(null);
  const focusedOnEntry = useRef(false);
  const [hasInput, setHasInput] = useState(false);
  const answered = Boolean(result);
  const letterOrder = inputFormat === "letter-order";

  useEffect(() => {
    if (letterOrder || answered || !form.current || !input.current || !preview.current) return;
    return bindJapaneseInput({
      form: form.current,
      input: input.current,
      preview: preview.current,
      guide: guide.current ?? undefined,
      script,
      onSubmit: ({ raw, kana }) => onAnswer(raw, kana),
    });
  }, [letterOrder, answered, onAnswer, script]);

  useEffect(() => {
    if (answered) continueButton.current?.focus({ preventScroll: true });
  }, [answered]);

  useEffect(() => {
    if (answered || busy || focusedOnEntry.current) return;
    // Run after the study view moves focus to the step heading and scrolls into place.
    const timer = window.setTimeout(() => {
      focusedOnEntry.current = focusDesktopStudyAnswer(input.current);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [answered, busy]);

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
    placeholder={consonantHint}
    lang={letterOrder ? "en" : "ja"}
    enterKeyHint="done"
    inputMode="text"
    autoComplete="off"
    autoCorrect="off"
    autoCapitalize={letterOrder ? "characters" : "none"}
    spellCheck={false}
    data-result={result ? (result.correct ? "correct" : "incorrect") : undefined}
    aria-describedby={result ? "lesson-answer-feedback" : consonantHint ? "consonant-guide" : undefined}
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
      {consonantHint && <ConsonantGuide key={consonantHint} />}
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
              {result.continueLabel}<ShortcutHint keys="Enter" />
            </button>
          </div>
        </>
      ) : (
        <>
          {!letterOrder && <span className="input-preview" key="preview" ref={preview} lang="ja" aria-hidden="true" />}
          {!letterOrder && <span className="nasal-guide" ref={guide} role="status" />}
          <div className="study-actions">
            <button className="button" type="button" disabled={busy} onClick={() => onAnswer()}>不知道</button>
            <button className="button primary" type="submit" disabled={busy}>{busy ? "正在确认…" : "确认"}</button>
          </div>
        </>
      )}
    </form>
  );
}
