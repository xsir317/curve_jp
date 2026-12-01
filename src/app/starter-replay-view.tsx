"use client";

import { useEffect, useRef, useState } from "react";
import type { StarterReplayState } from "../domain/study.ts";
import { AudioControls } from "./exercise-controls.tsx";
import { requestApi } from "./study-api.ts";

const playbackDate = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeZone: "Asia/Shanghai" });

export function StarterReplayView() {
  const [state, setState] = useState<StarterReplayState | null>(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const activeAudio = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    void requestApi<StarterReplayState>("/api/starter-replay", undefined, controller.signal)
      .then((result) => { if (!controller.signal.aborted) setState(result); })
      .catch((cause: Error) => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [version]);

  return (
    <section className="panel stack" aria-labelledby="starter-replay-heading">
      <h2 id="starter-replay-heading">回放对比</h2>
      {error && <>
        <p className="error-message" role="alert">{error}</p>
        <button className="button" type="button" onClick={() => { setError(""); setVersion((previous) => previous + 1); }}>重新加载回放</button>
      </>}
      {!state && !error && <p className="muted" role="status">正在加载回放…</p>}
      {state?.replays.length === 0 && <p className="muted">在起步课完整听完一段对话后，可以回来重听。</p>}
      {state?.replays.map(({ lessonId, title, audio, playedAt }) => (
        <div className="stack" key={lessonId}>
          <h3>{title}</h3>
          <p className="muted">首次听完 <time dateTime={playedAt}>{playbackDate.format(new Date(playedAt))}</time></p>
          <AudioControls src={audio} label={`重听${title}`} activeAudio={activeAudio} />
        </div>
      ))}
    </section>
  );
}
