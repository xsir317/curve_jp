"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { isSupplementalLevel, startsAtOrAbove, type LearningStartingLevel } from "../domain/learning-start.ts";
import type { FormalStudyLevel } from "../domain/formal-study.ts";
import type { Account, LearningOverviewResult, Profile, StudyState, TodayActivityResult, WordPracticeDimension } from "../domain/study.ts";
import { THEME_OPTIONS, readThemePreference, saveThemePreference, type ThemePreference } from "../web/theme.ts";
import { BrandMark } from "./brand-mark.tsx";
import { LearningNav, type LearningNavScreen } from "./learning-nav.tsx";
import { LearningProgressOverview, TodayLearningActivity } from "./learning-overview.tsx";
import { RegularMaterialView } from "./regular-material-view.tsx";
import { StarterReviewView } from "./starter-review-view.tsx";
import { StarterView } from "./starter-view.tsx";
import { requestApi } from "./study-api.ts";
import { StudyView } from "./study-view.tsx";

const GOALS = [
  ["jlpt", "考级"],
  ["gaokao", "高考"],
  ["career", "就业"],
  ["life", "生活"],
  ["hobby", "爱好"],
] as const;

const STARTING_LEVELS = {
  beginner: "从假名入门",
  N5: "已会假名，从 N5 开始",
  N4: "已学过 N5，从 N4 开始",
  N3: "已学过 N4，从 N3 开始",
};

type AdvancedLevel = "N2" | "N1";

function startingLevelLabel(level: LearningStartingLevel) {
  return level in STARTING_LEVELS ? STARTING_LEVELS[level as keyof typeof STARTING_LEVELS] : `从 ${level} 开始`;
}

type Screen = LearningNavScreen;
type DashboardStudyState = StudyState & {
  eligible?: boolean; enabled?: boolean; n5StudyEnabled?: boolean; n4StudyEnabled?: boolean; n3StudyEnabled?: boolean;
  n2StudyEnabled?: boolean; n1StudyEnabled?: boolean;
};
type KanaStartMode = "daily" | "exit" | "extra-review";
type KanaPlanProps = {
  study: DashboardStudyState;
  minutes: number;
  busy: boolean;
  onStart: (mode: KanaStartMode) => void;
};
type AccountResult = { account: Account | null };
type ProfileUpdate = Omit<Profile, "formalStartingLevel"> & { changeStartingLevel?: LearningStartingLevel };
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
      <p className="brand"><BrandMark /></p>
      <h1>开始学日语</h1>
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

const MINUTE_PRESETS = [10, 15, 20, 30] as const;

export function ThemeSettings() {
  const [preference, setPreference] = useState<ThemePreference>("system");

  useEffect(() => {
    setPreference(readThemePreference());
  }, []);

  function selectTheme(next: ThemePreference) {
    setPreference(saveThemePreference(next));
  }

  return (
    <section className="panel stack activity-status" aria-labelledby="theme-settings-heading">
      <fieldset className="goals">
        <legend id="theme-settings-heading">外观主题</legend>
        <p className="field-note">立即生效并保存在当前设备，默认跟随系统设置。</p>
        <div className="goal-choices">
          {THEME_OPTIONS.map(({ value, label }) => (
            <label key={value}>
              <input type="radio" name="themePreference" value={value} checked={preference === value}
                onChange={() => selectTheme(value)} />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
    </section>
  );
}

export function ProfileForm({ profile, busy, error, savedMessage, onDirty, onSubmit, advancedLevels = [], availableSupplements }: {
  profile: Profile | null;
  busy: boolean;
  error: string;
  savedMessage?: string;
  onDirty?: () => void;
  onSubmit: (data: ProfileUpdate) => void;
  advancedLevels?: readonly AdvancedLevel[];
  availableSupplements?: readonly FormalStudyLevel[];
}) {
  const currentLevel = profile?.formalStartingLevel ?? profile?.startingLevel;
  const levels = [...Object.keys(STARTING_LEVELS) as (keyof typeof STARTING_LEVELS)[], ...advancedLevels];
  const [selectedLevel, setSelectedLevel] = useState(currentLevel);
  const [minutesInput, setMinutesInput] = useState(String(profile?.minutes ?? 10));
  const supplementChoices: FormalStudyLevel[] = levels.filter((level): level is FormalStudyLevel =>
    level !== "beginner" && (availableSupplements?.includes(level) ?? true) && isSupplementalLevel(selectedLevel ?? currentLevel, level));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const domains = String(fields.get("domains") ?? "")
      .split(/[,，、]/u)
      .map((domain) => domain.trim())
      .filter(Boolean);
    const startingLevel = fields.get("startingLevel") as LearningStartingLevel | null;
    onSubmit({
      goals: fields.getAll("goals").map(String),
      minutes: Number(fields.get("minutes")),
      domains: [...new Set(domains)],
      showLearningActivity: fields.has("showLearningActivity"),
      ...(profile && advancedLevels.length > 0 && { includeAdvancedElectives: fields.has("includeAdvancedElectives") }),
      ...(profile && supplementChoices.length > 0 && { supplementalLevels: fields.getAll("supplementalLevels") as FormalStudyLevel[] }),
      ...(startingLevel && startingLevel !== currentLevel && (currentLevel ? { changeStartingLevel: startingLevel } : { startingLevel })),
    });
  }

  return (
    <form className="panel stack" onSubmit={submit} onChange={onDirty}>
      <fieldset className="goals" disabled={busy} aria-describedby="learning-start-help">
        <legend>学习起点</legend>
        <p className="field-note" id="learning-start-help">调整起点会影响后续的新学安排。已开始的课程会保留进度。</p>
        {currentLevel && !levels.includes(currentLevel) && <p className="field-note">当前起点 · {startingLevelLabel(currentLevel)}</p>}
        <div className="radio-list">
          {levels.map((level) => (
            <label key={level}>
              <input type="radio" name="startingLevel" value={level} required={!profile} defaultChecked={level === currentLevel}
                onChange={() => setSelectedLevel(level)} />
              {startingLevelLabel(level)}
            </label>
          ))}
        </div>
      </fieldset>
      {profile && supplementChoices.length > 0 && <fieldset className="goals" disabled={busy} aria-describedby="supplemental-help">
        <legend>补学课程</legend>
        <div className="goal-choices">{supplementChoices.map((level) => <label key={level}>
          <input type="checkbox" name="supplementalLevels" value={level} defaultChecked={profile.supplementalLevels?.includes(level)} />
          {level}
        </label>)}</div>
        <p className="field-note" id="supplemental-help">关闭某一级后，将暂停该级新学、续做和复习。重新开启可接着学。</p>
      </fieldset>}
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
      <div className="field">
        <label htmlFor="daily-minutes">每天学习时间（分钟）</label>
        <div className="minute-presets" role="group" aria-label="常用学习时间">
          {MINUTE_PRESETS.map((preset) => (
            <button key={preset} type="button" className="minute-preset" disabled={busy}
              aria-pressed={minutesInput === String(preset)}
              onClick={() => {
                setMinutesInput(String(preset));
                onDirty?.();
              }}>
              {preset} 分钟
            </button>
          ))}
        </div>
        <input id="daily-minutes" name="minutes" type="number" inputMode="numeric" min={1} max={1440} step={1}
          value={minutesInput} onChange={(event) => setMinutesInput(event.currentTarget.value)} required disabled={busy} />
      </div>
      <label className="field">
        感兴趣的话题
        <input name="domains" placeholder="如料理、旅行" defaultValue={profile?.domains.join("、")} disabled={busy} />
        <span className="field-note">可选，多个话题用逗号隔开。</span>
      </label>
      {profile && advancedLevels.length > 0 && (
        <fieldset className="goals" disabled={busy} aria-describedby="advanced-electives-help">
          <legend>选修词汇</legend>
          <div className="goal-choices">
            <label><input type="checkbox" name="includeAdvancedElectives" defaultChecked={profile.includeAdvancedElectives} />
              学习 N2、N1 选修词汇</label>
          </div>
          <p className="field-note" id="advanced-electives-help">核心课完成后可开始选修。关闭会暂停选修新课和后续复习，已学进度保留。</p>
        </fieldset>
      )}
      {profile && (
        <fieldset className="goals" disabled={busy}>
          <legend>展示偏好</legend>
          <div className="goal-choices">
            <label>
              <input type="checkbox" name="showLearningActivity" defaultChecked={profile.showLearningActivity} />
              显示学习日历和今日记录
            </label>
          </div>
        </fieldset>
      )}
      <button className="button primary full" type="submit" disabled={busy}>
        {busy ? "正在保存…" : profile ? "保存" : "进入今日"}
      </button>
      {savedMessage && !error && <p className="saved-message" role="status">{savedMessage}</p>}
      <ErrorText message={error} />
    </form>
  );
}

function KanaPlan({ study, minutes, busy, onStart, katakana = false }: KanaPlanProps & { katakana?: boolean }) {
  const { due, newItems, lesson, progress, dailyCompleted } = study;
  const active = lesson?.question != null;
  const exhausted = study.kanaBudget?.exhausted;
  const canBegin = active || (!exhausted && (due > 0 || (!dailyCompleted && newItems > 0)));
  const canStartExit = progress.levelReady && !progress.exitPassed && !active;
  const exitLabel = katakana ? "片假名入门验证" : "平假名阶段测试";
  const startLabel = active ? (lesson.mode === "exit" ? (katakana ? "继续入门验证" : "继续阶段测试") : "继续学习")
    : due > 0 && (dailyCompleted || newItems === 0) ? "开始复习" : "开始学习";
  const heading = katakana || !progress.exitPassed ? "今天这一节" : "平假名复习";
  const primary = katakana || !study.starterEnabled || !progress.exitPassed;
  return (
    <section className="panel learning-overview" aria-labelledby="today-heading">
      <div className="overview-heading">
        <h2 id="today-heading">{heading}</h2>
        <Link className="daily-plan-link" href="/settings">每日安排 {minutes} 分钟</Link>
      </div>
      <dl className="metric-grid">
        <div><dt>待复习</dt><dd>{due} 项</dd></div>
        <div><dt>可新学</dt><dd>{newItems} 个</dd></div>
      </dl>
      {canBegin
        ? <button className={primary ? "button full primary" : "button full"} type="button" disabled={busy} onClick={() => onStart("daily")}>{busy ? "请稍等…" : startLabel}</button>
        : (exhausted || dailyCompleted || !canStartExit) && (
          <p className="muted">{exhausted ? "今天练到这里。" : dailyCompleted ? "今天这一节已完成。" : "今天暂时没有要练的字。"}</p>
        )}
      {canStartExit && (
        <>
          <button className={canBegin ? "button full" : "button full primary"} type="button" disabled={busy} onClick={() => onStart("exit")}>{exitLabel}</button>
          <p className="muted">20 题中答对至少 18 题即可通过。</p>
        </>
      )}
      {!canBegin && exhausted && study.kanaBudget?.extraReviewAvailable && (
        <button className="button full" type="button" disabled={busy} onClick={() => onStart("extra-review")}>再练一组</button>
      )}
      {!canBegin && dailyCompleted && !katakana && <Link className="button full" href="/media">看看日语影视推荐</Link>}
    </section>
  );
}

export function Today(props: Omit<KanaPlanProps, "study"> & {
  study: DashboardStudyState | null;
  startingLevel?: LearningStartingLevel;
  advancedLevels?: readonly AdvancedLevel[];
  supplementalLevels?: readonly FormalStudyLevel[];
  studyPending?: boolean;
}) {
  const { study, startingLevel, advancedLevels, supplementalLevels = [], studyPending = true } = props;
  const pending = studyPending ? <p role="status">正在加载学习数据…</p> : null;
  const showStartingCourse = (startingLevel === "N2" || startingLevel === "N1") && advancedLevels?.includes(startingLevel);
  if (!study && !showStartingCourse) return pending;

  const progress = study?.progress;
  const showStarter = !startsAtOrAbove(startingLevel, "N4") && study?.starterEnabled && progress?.exitPassed;
  const exhausted = study?.kanaBudget?.exhausted;
  const showRegular = study?.regularMaterialEnabled && study.katakanaEligible;
  const advancedStart = startsAtOrAbove(startingLevel, "N5");
  const directStart = startsAtOrAbove(startingLevel, "N4");
  const courses = ([
    ["N4", study?.n4StudyEnabled, "N4 课程"],
    ["N3", study?.n3StudyEnabled, "N3 文字课程"],
    ["N2", study ? study.n2StudyEnabled : startingLevel === "N2", "N2 文字课程"],
    ["N1", study ? study.n1StudyEnabled : startingLevel === "N1", "N1 文字课程"],
  ] as const).filter(([, enabled]) => enabled);
  const lowerCourses = directStart
    ? courses.filter(([level]) => isSupplementalLevel(startingLevel, level) && supplementalLevels.includes(level)).reverse() : [];
  const lowerN5 = directStart && supplementalLevels.includes("N5") && study?.n5StudyEnabled;
  const primaryN5 = advancedStart || progress?.kanaGraduated;
  const n5Entry = !directStart && study?.n5StudyEnabled && (
    <section className="panel learning-overview learning-entry" aria-labelledby="n5-study-entry-heading">
      <h2 id="n5-study-entry-heading">N5 日课</h2>
      <Link className={primaryN5 ? "button primary full" : "button full"} href="/regular/study">继续新学与复习</Link>
    </section>
  );
  const phaseSummary = advancedStart ? `学习起点 · ${startingLevel}` : progress && (progress.kanaGraduated ? "平假名入门已完成" : progress.exitPassed
    ? "已通过平假名阶段测试" : `平假名 · 已认识 ${progress.recognitionVerified} / ${progress.total}`);
  const courseEntries = courses.map(([level, , title]) => {
    const route = level.toLowerCase();
    const heading = `${route}-study-entry-heading`;
    const primary = level === startingLevel;
    return { level, primary, entry: <section key={level} className="panel learning-overview learning-entry" aria-labelledby={heading}>
      <h2 id={heading}>{title}</h2>
      <Link className={primary ? "button primary full" : "button full"} href={`/${route}`}>进入 {title}</Link>
    </section> };
  });

  return (
    <>
      <header className="dashboard-title">
        <h1>今日</h1>
        <div className="dashboard-meta">
          <p className="muted">{phaseSummary}</p>
          {(directStart || primaryN5) && <Link className="daily-plan-link" href="/settings">每日安排 {props.minutes} 分钟</Link>}
        </div>
      </header>
      {study?.formalToday && <FormalTodayPlan plan={study.formalToday} />}
      {courseEntries.filter(({ primary }) => primary).map(({ entry }) => entry)}
      {primaryN5 && n5Entry}
      {showRegular && (
        <section className="panel learning-overview learning-entry" aria-labelledby="regular-entry-heading">
          <h2 id="regular-entry-heading">常规期阅读</h2>
          <Link className={directStart || study?.n5StudyEnabled ? "button full" : "button primary full"} href="/regular">进入阅读课</Link>
        </section>
      )}
      {study?.katakanaEligible && (
        <section className="panel learning-overview learning-entry" aria-labelledby="katakana-entry-heading">
          <h2 id="katakana-entry-heading">片假名</h2>
          <p className="muted">对照认识的平假名学习字形，再拼读外来词。</p>
          <Link className={directStart || showRegular || study.n5StudyEnabled ? "button full" : "button primary full"} href="/katakana">进入片假名单元</Link>
        </section>
      )}
      {showStarter && (
        <section className="panel learning-overview learning-entry" aria-labelledby="starter-entry-heading">
          <h2 id="starter-entry-heading">起步期课程</h2>
          <p className="muted">{exhausted ? "今天练到这里。想继续时，可以进入起步期。" : "从短对话开始，练习逐句听写和替换表达。"}</p>
          <Link className={directStart || exhausted || study?.katakanaEligible ? "button full" : "button primary full"} href="/starter">进入起步期</Link>
          {study?.starterReviewEnabled && <Link className="button full" href="/starter/review">起步课复习</Link>}
        </section>
      )}
      {!directStart && progress?.kanaGraduated && !showStarter && <p className="muted">起步课暂未开放。</p>}
      {!directStart && study && !study.progress.kanaGraduated && <KanaPlan {...props} study={study} />}
      {!primaryN5 && n5Entry}
      {courseEntries.filter(({ level, primary }) => !primary && !(directStart && startsAtOrAbove(startingLevel, level)))
        .map(({ entry }) => entry)}
      {(lowerCourses.length > 0 || lowerN5) && (
        <section className="panel learning-overview learning-entry" aria-labelledby="lower-courses-heading">
          <h2 id="lower-courses-heading">补学课程</h2>
          <ul className="course-directory-list">
            {lowerCourses.map(([level, , title]) => (
              <li key={level}>
                <Link className="course-directory-link" href={`/${level.toLowerCase()}`}>
                  <span>{title}</span>
                  <span className="course-directory-chevron" aria-hidden="true">›</span>
                </Link>
              </li>
            ))}
            {lowerN5 && (
              <li>
                <Link className="course-directory-link" href="/regular/study">
                  <span>N5 日课</span>
                  <span className="course-directory-chevron" aria-hidden="true">›</span>
                </Link>
              </li>
            )}
          </ul>
        </section>
      )}
      {!study && pending}
    </>
  );
}

function FormalTodayPlan({ plan }: { plan: NonNullable<StudyState["formalToday"]> }) {
  const { review, newStudyAvailable, lessonInProgress } = plan;
  const completed = review.completedToday && review.available === 0 && !review.sharedInProgress && !review.inProgress;
  const reviewStatus = review.sharedInProgress ? "有复习可以继续"
    : review.available > 0 ? `今日可复习 ${review.available} 项`
    : completed ? "今日复习已完成"
    : review.extraAvailable ? "有到期内容可加练"
    : review.inProgress ? "有复习可以继续"
    : review.outstanding > 0 ? `${review.outstanding} 项到期，留待后续安排`
    : "暂无待复习内容";
  const newStatus = newStudyAvailable ? "今日有可新学内容"
    : lessonInProgress ? "有课程可以继续" : "今日暂无可新学内容";
  const canOpenReview = review.sharedInProgress || review.available > 0 || review.extraAvailable;
  return <section className="panel stack learning-entry" aria-labelledby="formal-today-heading">
    <h2 id="formal-today-heading">正式课安排</h2>
    <dl className="metric-grid formal-summary-grid">
      <div><dt>复习</dt><dd>{reviewStatus}</dd></div>
      <div><dt>新学</dt><dd>{newStatus}</dd></div>
    </dl>
    {canOpenReview && (
      <Link className={completed ? "button full" : "button primary full"} href="/review">
        {review.sharedInProgress ? "继续今日复习" : completed ? "查看加练" : "查看今日复习"}
      </Link>
    )}
  </section>;
}

function Katakana(props: KanaPlanProps) {
  const { enabled, eligible, progress } = props.study;
  const available = Boolean(enabled && eligible);
  const graduated = available && progress.kanaGraduated;
  const status = graduated ? "片假名入门验证已通过。"
    : enabled ? "完成起步期课程后可开始学习。" : "片假名单元暂未开放。";
  return (
    <>
      <header className="dashboard-title">
        <h1>片假名</h1>
        {available && !graduated && <p className="muted">认读已验证 {progress.recognitionVerified} / {progress.total}，听辨已验证 {progress.listeningVerified} / {progress.total}</p>}
      </header>
      {available && !graduated ? <KanaPlan {...props} katakana /> : (
        <section className="panel stack">
          <p>{status}</p>
          {graduated
            ? <Link className="button full" href="/kana">查看五十音图</Link>
            : <Link className="button full" href="/">返回今日</Link>}
        </section>
      )}
    </>
  );
}

export function Progress({ result, showLearningActivity }: {
  result: LearningOverviewResult; showLearningActivity: boolean;
}) {
  const { formalStudyLevel: level } = result;
  const showBeginnerProgress = !level;
  const { nextDue } = result.n5;
  const nextReview = nextDue ? new Date(nextDue) : null;
  const nextReviewLabel = nextReview && (nextReview.getTime() <= Date.now()
    ? "已到期"
    : new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", timeZone: "Asia/Shanghai" }).format(nextReview));
  return (
    <>
      <header className="dashboard-title">
        <h1>进度</h1>
        {showBeginnerProgress && (nextDue || !result.phases.kana.kanaGraduated) && (
          <p className="muted">下次复习 {nextDue ? <time dateTime={nextDue}>{nextReviewLabel}</time> : "暂无"}</p>
        )}
      </header>
      <LearningProgressOverview activity={result.activity} progress={result.n5} phases={result.phases}
        showLearningActivity={showLearningActivity} level={level} formalStudy={result.formalStudy} />
    </>
  );
}

export { LearningNav };

export function LearningApp({ screen, wordFocus, advancedLevels, availableSupplements }: {
  screen: Screen; wordFocus?: WordPracticeDimension; advancedLevels?: readonly AdvancedLevel[];
  availableSupplements?: readonly FormalStudyLevel[];
}) {
  const router = useRouter();
  const [account, setAccount] = useState<Account | null | undefined>(undefined);
  const [study, setStudy] = useState<DashboardStudyState | null>(null);
  const [overview, setOverview] = useState<TodayActivityResult | LearningOverviewResult | null>(null);
  const [inLesson, setInLesson] = useState(false);
  const [error, setError] = useState("");
  const [savedMessage, setSavedMessage] = useState("");
  const [studyError, setStudyError] = useState("");
  const [overviewError, setOverviewError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sessionVersion, setSessionVersion] = useState(0);
  const [dataVersion, setDataVersion] = useState(0);
  const requestInProgress = useRef(false);
  const studyRefresh = useRef<AbortController | null>(null);
  const username = account?.username;
  const hasProfile = Boolean(account?.profile);
  const showLearningActivity = account?.profile?.showLearningActivity === true;
  const loadOverview = screen === "progress" || (screen === "today" && showLearningActivity);
  const studyEndpoint = screen === "today" ? "/study" : screen === "katakana" ? "/katakana" : null;
  const refreshDashboard = Boolean(studyEndpoint) || screen === "progress";

  useEffect(() => {
    const controller = new AbortController();
    void requestApi<AccountResult>("/session", undefined, controller.signal)
      .then(({ account }) => { if (!controller.signal.aborted) setAccount(account); })
      .catch((cause: Error) => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [sessionVersion]);

  useEffect(() => {
    if (!username || !hasProfile || !studyEndpoint || inLesson || requestInProgress.current) return;
    const controller = new AbortController();
    studyRefresh.current = controller;
    void requestApi<DashboardStudyState>(studyEndpoint, undefined, controller.signal)
      .then((state) => {
        if (controller.signal.aborted) return;
        setStudy(state);
        setStudyError("");
      })
      .catch((cause: Error) => { if (!controller.signal.aborted) setStudyError(cause.message); });
    return () => {
      controller.abort();
      studyRefresh.current = null;
    };
  }, [username, hasProfile, studyEndpoint, inLesson, dataVersion]);

  useEffect(() => {
    if (!username || !hasProfile || !loadOverview || inLesson) return;
    const controller = new AbortController();
    const path = screen === "today" ? "/progress?view=today" : "/progress";
    void requestApi<TodayActivityResult | LearningOverviewResult>(path, undefined, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setOverview(data);
        setOverviewError("");
      })
      .catch((cause: Error) => { if (!controller.signal.aborted) setOverviewError(cause.message); });
    return () => controller.abort();
  }, [username, hasProfile, screen, loadOverview, inLesson, dataVersion]);

  useEffect(() => {
    if (!username || !hasProfile || !refreshDashboard || inLesson) return;
    const refresh = () => setDataVersion((version) => version + 1);
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [username, hasProfile, refreshDashboard, inLesson]);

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

  function showLesson(active: boolean) {
    setError("");
    setInLesson(active);
    window.scrollTo(0, 0);
  }

  function reloadData() {
    setStudyError("");
    setOverviewError("");
    setDataVersion((version) => version + 1);
  }

  function access(data: AccessDetails | { action: "logout" }) {
    void run(async () => {
      const result = await requestApi<AccountResult>("/session", data);
      setStudy(null);
      setOverview(null);
      setStudyError("");
      setOverviewError("");
      setAccount(result.account);
      if (data.action === "logout" && screen !== "today") router.replace("/");
    });
  }

  function saveProfile(data: ProfileUpdate) {
    setSavedMessage("");
    void run(async () => {
      const result = await requestApi<AccountResult>("/profile", data);
      setAccount(result.account);
      reloadData();
      if (screen === "settings") setSavedMessage("设置已保存。");
    });
  }

  function start(mode: KanaStartMode) {
    if (!studyEndpoint) return;
    void run(async () => {
      // A dashboard response started before this write can still describe the previous lesson.
      studyRefresh.current?.abort();
      const { state } = await requestApi<{ state: DashboardStudyState }>(
        studyEndpoint, { action: "start", ...(mode === "daily" ? {} : { mode }) },
      );
      setStudy((prior) => ({ ...prior, ...state }));
      setStudyError("");
      if (state.lesson?.question && !state.progress.kanaGraduated) showLesson(true);
    });
  }

  if (account === undefined) {
    return (
      <main className="app-shell status-page">
        <p className="brand"><BrandMark /></p>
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
        <p className="brand"><BrandMark /></p>
        <h1>学习安排</h1>
        <p className="page-intro">选择学习起点和每天可以投入的时间。</p>
        <ProfileForm profile={null} busy={busy} error={error} onSubmit={saveProfile} advancedLevels={advancedLevels} />
        <div className="settings-actions">
          <button className="button minimal" type="button" disabled={busy} onClick={() => access({ action: "logout" })}>退出账号</button>
        </div>
      </main>
    );
  }
  if (screen === "starter") {
    return <StarterView />;
  }
  if (screen === "starter-review") {
    return <StarterReviewView focus={wordFocus} />;
  }
  if (screen === "regular") {
    return <RegularMaterialView />;
  }
  if (inLesson && study) {
    return <StudyView state={study} katakana={screen === "katakana"} onUpdate={setStudy} onExit={() => showLesson(false)} />;
  }

  const dailyActivity = overview && "today" in overview ? overview.today : null;
  const progress = overview && "n5" in overview ? overview : null;
  const startingLevel = account.profile.formalStartingLevel ?? account.profile.startingLevel;
  const dataError = screen === "progress" ? overviewError : studyError;
  const dashboardError = screen === "settings" ? "" : dataError || (loadOverview ? overviewError : "");
  return (
    <div className="app-shell">
      <header className="top-bar dashboard-bar">
        <Link href="/" className="brand" aria-label="Curve 今日"><BrandMark /></Link>
        <LearningNav screen={screen} placement="desktop" />
        <Link className="button minimal" href="/settings" aria-current={screen === "settings" ? "page" : undefined}>设置</Link>
      </header>
      <main className="dashboard">
        {screen === "settings" ? <>
          <header className="dashboard-title"><h1>设置</h1><p className="muted">{account.username}</p></header>
          <ProfileForm profile={account.profile} busy={busy} error={error} savedMessage={savedMessage}
            onDirty={() => setSavedMessage("")} onSubmit={saveProfile} advancedLevels={advancedLevels}
            availableSupplements={availableSupplements} />
          <ThemeSettings />
          <div className="settings-actions">
            <button className="button" type="button" disabled={busy} onClick={() => access({ action: "logout" })}>退出账号</button>
            <Link className="button minimal" href="/about">关于</Link>
          </div>
        </> : screen === "progress" && progress
          ? <Progress result={progress} showLearningActivity={showLearningActivity} />
          : screen === "today" ? <>
            <Today study={study} minutes={account.profile.minutes} busy={busy} onStart={start} advancedLevels={advancedLevels} studyPending={!studyError}
              startingLevel={startingLevel} supplementalLevels={account.profile.supplementalLevels} />
            {study && showLearningActivity && (dailyActivity ? <TodayLearningActivity activity={dailyActivity} />
              : !overviewError ? <p className="muted activity-status" role="status">正在加载今日记录…</p> : null)}
          </> : screen === "katakana" && study
            ? <Katakana study={study} minutes={account.profile.minutes} busy={busy} onStart={start} />
            : !dataError && <p role="status">正在加载学习数据…</p>}
        {dashboardError && (
          <div className="stack activity-status">
            <ErrorText message={dashboardError} />
            <button className="button" type="button" onClick={reloadData}>重新加载</button>
          </div>
        )}
        {screen !== "settings" && <div className="settings-actions"><ErrorText message={error} /></div>}
      </main>
      <LearningNav screen={screen} placement="mobile" />
    </div>
  );
}
