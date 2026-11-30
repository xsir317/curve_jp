"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { StudyView } from "./study-view.tsx";
import { requestApi } from "./study-types.ts";
import type { Account, Profile, StudyResult, StudyState } from "./study-types.ts";

const GOALS = [
  ["jlpt", "考级"],
  ["gaokao", "高考"],
  ["career", "就业"],
  ["life", "生活"],
  ["hobby", "爱好"],
] as const;

type Screen = "today" | "progress" | "settings" | "lesson";
type AccountResult = { account: Account | null };
type AccessDetails = { action: "register" | "login"; username: string; password: string; inviteCode?: string };

function ErrorText({ message }: { message: string }) {
  return message ? <p className="error-message" role="alert">{message}</p> : null;
}

function AccessForm({ busy, error, onSubmit, onModeChange }: {
  busy: boolean;
  error: string;
  onSubmit: (data: AccessDetails) => void;
  onModeChange: () => void;
}) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const registering = mode === "register";

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    onSubmit({
      action: mode,
      username: String(fields.get("username") ?? "").trim(),
      password: String(fields.get("password") ?? ""),
      ...(registering ? { inviteCode: String(fields.get("inviteCode") ?? "").trim() } : {}),
    });
  }

  return (
    <main className="app-shell access-shell">
      <p className="brand">Curve</p>
      <h1>从平假名开始</h1>
      <p className="page-intro">登录后继续学日语，或使用邀请码注册。 <Link className="kana-nav-link" href="/kana">查看五十音图</Link></p>
      <section className="panel" aria-label="账号">
        <div className="auth-mode" role="group" aria-label="登录或注册">
          <button type="button" disabled={busy} aria-pressed={!registering} onClick={() => { setMode("login"); onModeChange(); }}>登录</button>
          <button type="button" disabled={busy} aria-pressed={registering} onClick={() => { setMode("register"); onModeChange(); }}>邀请码注册</button>
        </div>
        <form className="stack" onSubmit={submit}>
          <label className="field">
            用户名
            <input name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required disabled={busy} />
            {registering && <span className="field-note">2 至 32 个字母、汉字、数字、短横线或下划线。</span>}
          </label>
          <label className="field">
            密码
            <input name="password" type="password" autoComplete={registering ? "new-password" : "current-password"} minLength={registering ? 8 : undefined} maxLength={128} required disabled={busy} />
            {registering && <span className="field-note">8 至 128 个字符。</span>}
          </label>
          {registering && (
            <label className="field">
              邀请码
              <input name="inviteCode" autoComplete="off" autoCapitalize="none" spellCheck={false} required disabled={busy} />
            </label>
          )}
          <button className="button primary full" type="submit" disabled={busy}>
            {busy ? "请稍等…" : registering ? "创建账号" : "登录"}
          </button>
          <ErrorText message={error} />
        </form>
      </section>
    </main>
  );
}

function ProfileForm({ profile, busy, error, onSubmit }: {
  profile: Profile | null;
  busy: boolean;
  error: string;
  onSubmit: (data: Profile) => void;
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const domains = String(fields.get("domains") ?? "")
      .split(/[,，、]/u)
      .map((domain) => domain.trim())
      .filter(Boolean);
    onSubmit({
      goals: fields.getAll("goals").map(String),
      minutes: Number(fields.get("minutes")),
      domains: [...new Set(domains)],
    });
  }

  return (
    <form className="panel stack" onSubmit={submit}>
      <fieldset className="goals" disabled={busy}>
        <legend>学习目的 <span className="field-note">可多选</span></legend>
        <div className="goal-choices">
          {GOALS.map(([value, label]) => (
            <label key={value}>
              <input type="checkbox" name="goals" value={value} defaultChecked={profile?.goals.includes(value)} />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="field">
        每天学习时间（分钟）
        <input name="minutes" type="number" inputMode="numeric" min={1} max={1440} step={1} defaultValue={profile?.minutes ?? 10} required disabled={busy} />
      </label>
      <label className="field">
        感兴趣的话题
        <input name="domains" placeholder="如料理、旅行" defaultValue={profile?.domains.join("、")} disabled={busy} />
        <span className="field-note">可选，多个话题用逗号隔开。</span>
      </label>
      <button className="button primary full" type="submit" disabled={busy}>
        {busy ? "正在保存…" : profile ? "保存" : "进入今日"}
      </button>
      <ErrorText message={error} />
    </form>
  );
}

function Today({ study, busy, onStart }: { study: StudyState; busy: boolean; onStart: (exit: boolean) => void }) {
  const { due, newItems, lesson, progress, dailyCompleted } = study;
  const active = lesson?.question != null;
  const canBegin = active || due > 0 || (!dailyCompleted && newItems > 0);
  const startLabel = active ? (lesson.mode === "exit" ? "继续出口测试" : "继续学习")
    : dailyCompleted ? "开始复习" : "开始学习";

  return (
    <>
      <header className="dashboard-title">
        <h1>今日</h1>
        <p className="muted">平假名 · 已认识 {progress.recognition} / {progress.total}</p>
      </header>
      <section className="panel learning-overview" aria-labelledby="today-heading">
        <h2 id="today-heading">今天这一节</h2>
        <dl className="metric-grid">
          <div><dt>待复习</dt><dd>{due} 项</dd></div>
          <div><dt>可新学</dt><dd>{newItems} 个</dd></div>
        </dl>
        {canBegin
          ? <button className="button primary full" type="button" disabled={busy} onClick={() => onStart(false)}>{busy ? "请稍等…" : startLabel}</button>
          : <p className="muted">{dailyCompleted ? "今天这一节已完成。" : "今天暂时没有要练的字。"}</p>}
        {progress.exitPassed && <p className="muted">已通过平假名出口测试。</p>}
        {progress.levelReady && !progress.exitPassed && !active && (
          <>
            <button className="button full" type="button" disabled={busy} onClick={() => onStart(true)}>平假名出口测试</button>
            <p className="muted">正确读出 20 个词，平均每词不超过 3 秒。</p>
          </>
        )}
      </section>
    </>
  );
}

function Progress({ study }: { study: StudyState }) {
  const { progress } = study;
  const measures = [
    { label: "认读", value: progress.recognition },
    { label: "听辨", value: progress.listening },
  ];
  const nextReview = progress.nextDue ? new Date(progress.nextDue) : null;
  const nextReviewLabel = nextReview && (nextReview.getTime() <= Date.now()
    ? "已到期"
    : new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", timeZone: "Asia/Shanghai" }).format(nextReview));
  return (
    <>
      <header className="dashboard-title">
        <h1>进度</h1>
        <p className="muted">掌握量按作答记录和复习时间计算。</p>
      </header>
      <section className="panel progress-metrics" aria-labelledby="progress-heading">
        <h2 id="progress-heading">平假名</h2>
        {measures.map(({ label, value }) => (
          <div key={label}>
            <div className="meter-label"><span>{label}</span><span>{value} / {progress.total}</span></div>
            <progress className="meter" max={progress.total || 1} value={value} aria-label={`平假名${label}掌握量`} />
          </div>
        ))}
        <dl className="meter-label">
          <dt className="muted">下次复习</dt>
          <dd>{progress.nextDue ? <time dateTime={progress.nextDue}>{nextReviewLabel}</time> : "暂无"}</dd>
        </dl>
      </section>
    </>
  );
}

export default function Page() {
  const [account, setAccount] = useState<Account | null | undefined>(undefined);
  const [study, setStudy] = useState<StudyState | null>(null);
  const [screen, setScreen] = useState<Screen>("today");
  const [error, setError] = useState("");
  const [studyError, setStudyError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sessionVersion, setSessionVersion] = useState(0);
  const [studyVersion, setStudyVersion] = useState(0);
  const requestInProgress = useRef(false);
  const username = account?.username;
  const hasProfile = Boolean(account?.profile);

  useEffect(() => {
    const controller = new AbortController();
    void requestApi<AccountResult>("/api/session", undefined, controller.signal)
      .then(({ account }) => { if (!controller.signal.aborted) setAccount(account); })
      .catch((cause: Error) => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [sessionVersion]);

  useEffect(() => {
    if (!username || !hasProfile) return;
    const controller = new AbortController();
    void requestApi<StudyState>("/api/study", undefined, controller.signal)
      .then((state) => { if (!controller.signal.aborted) setStudy(state); })
      .catch((cause: Error) => { if (!controller.signal.aborted) setStudyError(cause.message); });
    return () => controller.abort();
  }, [username, hasProfile, studyVersion]);

  useEffect(() => {
    if (!username || !hasProfile || (screen !== "today" && screen !== "progress")) return;
    const refresh = () => setStudyVersion((version) => version + 1);
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [username, hasProfile, screen]);

  async function run(action: () => Promise<void>) {
    if (requestInProgress.current) return;
    requestInProgress.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "操作失败，请再试一次。");
    } finally {
      requestInProgress.current = false;
      setBusy(false);
    }
  }

  function updateScreen(next: Screen) {
    setError("");
    setScreen(next);
    window.scrollTo(0, 0);
  }

  function access(data: AccessDetails | { action: "logout" }) {
    void run(async () => {
      const result = await requestApi<AccountResult>("/api/session", data);
      setStudy(null);
      setStudyError("");
      setAccount(result.account);
      updateScreen("today");
    });
  }

  function saveProfile(data: Profile) {
    void run(async () => {
      const result = await requestApi<AccountResult>("/api/profile", data);
      setAccount(result.account);
      setStudyError("");
      setStudyVersion((version) => version + 1);
      updateScreen("today");
    });
  }

  function start(exit: boolean) {
    void run(async () => {
      const { state } = await requestApi<StudyResult>("/api/study", { action: "start", ...(exit ? { mode: "exit" } : {}) });
      setStudy(state);
      setStudyError("");
      if (state.lesson?.question) updateScreen("lesson");
    });
  }

  if (account === undefined) {
    return (
      <main className="app-shell status-page">
        <p className="brand">Curve</p>
        {error ? <>
          <ErrorText message={error} />
          <button className="button" type="button" onClick={() => { setError(""); setSessionVersion((version) => version + 1); }}>重新连接</button>
        </> : <p role="status">正在打开学习页…</p>}
      </main>
    );
  }
  if (account === null) {
    return <AccessForm busy={busy} error={error} onSubmit={access} onModeChange={() => setError("")} />;
  }
  if (!account.profile) {
    return (
      <main className="app-shell setup-shell">
        <p className="brand">Curve</p>
        <h1>学习安排</h1>
        <p className="page-intro">告诉我们你想学什么，以及每天有多少时间。</p>
        <ProfileForm profile={null} busy={busy} error={error} onSubmit={saveProfile} />
        <div className="settings-actions">
          <button className="button minimal" type="button" disabled={busy} onClick={() => access({ action: "logout" })}>退出账号</button>
        </div>
      </main>
    );
  }
  if (screen === "lesson" && study) {
    return <StudyView state={study} onUpdate={setStudy} onExit={() => updateScreen("today")} />;
  }

  return (
    <div className="app-shell">
      <header className="top-bar">
        <span className="brand">Curve</span>
        <div className="top-actions">
          <Link className="button minimal" href="/kana">五十音图</Link>
          <button className="button minimal" type="button" disabled={busy} onClick={() => updateScreen(screen === "settings" ? "today" : "settings")}>
            {screen === "settings" ? "返回今日" : "设置"}
          </button>
        </div>
      </header>
      <main className="dashboard">
        {screen === "settings" ? <>
          <header className="dashboard-title"><h1>设置</h1><p className="muted">{account.username}</p></header>
          <ProfileForm profile={account.profile} busy={busy} error={error} onSubmit={saveProfile} />
          <div className="settings-actions">
            <button className="button" type="button" disabled={busy} onClick={() => access({ action: "logout" })}>退出账号</button>
          </div>
        </> : !study ? (
          studyError ? <div className="stack">
            <ErrorText message={studyError} />
            <button className="button" type="button" onClick={() => { setStudyError(""); setStudyVersion((version) => version + 1); }}>重新加载</button>
          </div> : <p role="status">正在加载学习数据…</p>
        ) : screen === "progress" ? <Progress study={study} /> : <Today study={study} busy={busy} onStart={start} />}
        {screen !== "settings" && <div className="settings-actions"><ErrorText message={error} /></div>}
      </main>
      {screen !== "settings" && (
        <nav className="bottom-nav" aria-label="学习导航">
          <button type="button" disabled={busy} aria-current={screen === "today" ? "page" : undefined} onClick={() => updateScreen("today")}>今日</button>
          <button type="button" disabled={busy} aria-current={screen === "progress" ? "page" : undefined} onClick={() => updateScreen("progress")}>进度</button>
        </nav>
      )}
    </div>
  );
}
