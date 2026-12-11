"use client";

import Link from "next/link";
import { Fragment, useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import type { FormalStudyLevel } from "../domain/formal-study.ts";
import type { FormalStudyProgress, LearningActivity, LearningActivityDay, LearningPhases, N5Progress } from "../domain/study.ts";
import { OutsideInputReminder } from "./outside-input-reminder.tsx";
import { StarterReplayView } from "./starter-replay-view.tsx";
import styles from "./learning-overview.module.css";

type Category = N5Progress["groups"][number];
type ItemState = Category["items"][number]["state"];

const STATUS_LABELS: Record<ItemState, string> = {
  mastered: "已掌握",
  learning: "已学待掌握",
  unlearned: "未学习",
  unavailable: "待开放评估",
};
const ITEM_STATES = Object.keys(STATUS_LABELS) as ItemState[];
const PAGE_SIZE = 24;
const CALENDAR_ID = "activity-calendar";
const DAILY_METRICS = [
  ["newItems", "初练知识点", "个"],
  ["answers", "已作答", "题"],
  ["reviews", "其中复习", "题"],
] as const;
const DATE_FORMAT = new Intl.DateTimeFormat("zh-CN", { dateStyle: "long", timeZone: "UTC" });
const WEEK_LABELS = ["一", "二", "三", "四", "五", "六", "日"];

function utcDate(date: string) {
  return new Date(`${date}T00:00:00Z`);
}

function dayDescription(day: LearningActivityDay) {
  return `${DATE_FORMAT.format(utcDate(day.date))}，答题 ${day.answers} 题，初练 ${day.newItems} 个知识点，其中复习 ${day.reviews} 题`;
}

function DailyMetrics({ day }: { day: LearningActivityDay }) {
  return (
    <dl className={styles.dailyMetrics}>
      {DAILY_METRICS.map(([key, label, unit]) => (
        <div key={key}>
          <dt>{label}</dt>
          <dd>{day[key]} <span>{unit}</span></dd>
        </div>
      ))}
    </dl>
  );
}

export function TodayLearningActivity({ activity }: { activity: LearningActivity["today"] }) {
  return (
    <section className={`panel ${styles.today}`} aria-labelledby="today-activity-heading">
      <header className={styles.sectionHeader}>
        <h2 id="today-activity-heading">今日学习量</h2>
        <Link className="kana-nav-link" href={`/progress#${CALENDAR_ID}`}>看学习日历</Link>
      </header>
      <DailyMetrics day={activity} />
    </section>
  );
}

function ActivityCalendar({ activity }: { activity: LearningActivity }) {
  const { today, days } = activity;
  const [selectedDate, setSelectedDate] = useState(today.date);
  const calendar = useRef<HTMLElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const dayButtons = useRef<(HTMLButtonElement | null)[]>([]);
  const firstDay = days[0].date;
  const selectedIndex = days.findIndex(({ date }) => date === selectedDate);
  const selected = days[selectedIndex] ?? today;
  const mondayOffset = (utcDate(firstDay).getUTCDay() + 6) % 7;
  const weekCount = Math.ceil((days.length + mondayOffset) / 7);

  useEffect(() => {
    if (viewport.current) viewport.current.scrollLeft = viewport.current.scrollWidth;
  }, [today.date]);

  useEffect(() => {
    if (window.location.hash === `#${CALENDAR_ID}`) calendar.current?.scrollIntoView();
  }, []);

  function select(index: number, focus: boolean) {
    setSelectedDate(days[index].date);
    const button = dayButtons.current[index];
    if (!button) return;
    if (focus) button.focus({ preventScroll: true });
    if (!viewport.current) return;
    const bounds = viewport.current.getBoundingClientRect();
    const target = button.getBoundingClientRect();
    if (target.left < bounds.left || target.right > bounds.right) {
      viewport.current.scrollLeft += target.left - bounds.left - bounds.width / 2;
    }
  }

  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const steps: Record<string, number> = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1,
      Home: -index, End: days.length - 1 - index };
    const step = steps[event.key];
    if (step === undefined) return;
    event.preventDefault();
    select(Math.min(days.length - 1, Math.max(0, index + step)), true);
  }

  return (
    <section id={CALENDAR_ID} ref={calendar} className={`panel ${styles.calendar}`} aria-labelledby="calendar-heading">
      <header className={styles.sectionHeader}>
        <h2 id="calendar-heading">学习日历</h2>
        <span className="muted">最近 {days.length} 天</span>
      </header>
      <p className={styles.screenReader} id="calendar-controls">可用方向键选日期。左右移动一周，上下移动一天。</p>
      <div className={styles.calendarChart} role="group" aria-label="每日作答热度" aria-describedby="calendar-controls">
        <div className={styles.weekdayColumn} aria-hidden="true">
          <span className={styles.weekLabel}>周</span>
          {WEEK_LABELS.map((label) => <span className={styles.weekLabel} key={label}>{label}</span>)}
        </div>
        <div className={styles.calendarViewport} ref={viewport}>
          <div className={styles.calendarGrid} style={{ gridTemplateColumns: `repeat(${weekCount}, minmax(0.58rem, 1fr))` }}>
            {days.map((day, index) => {
              const position = mondayOffset + index;
              const column = Math.floor(position / 7) + 1;
              const row = position % 7 + 2;
              const description = dayDescription(day);
              return (
                <Fragment key={day.date}>
                  {day.date.endsWith("-01") && (
                    <span aria-hidden="true" className={styles.monthLabel} style={{ gridArea: `1 / ${column}` }}>
                      {Number(day.date.slice(5, 7))} 月
                    </span>
                  )}
                  <button className={styles.heatCell} type="button" data-intensity={day.intensity}
                    style={{ gridArea: `${row} / ${column}` }}
                    aria-label={description} title={description} aria-pressed={day.date === selected.date}
                    tabIndex={day.date === selected.date ? 0 : -1}
                    ref={(button) => { dayButtons.current[index] = button; }}
                    onClick={() => select(index, false)} onKeyDown={(event) => navigate(event, index)} />
                </Fragment>
              );
            })}
          </div>
        </div>
      </div>
      <div className={styles.heatLegend} aria-hidden="true">
        <span>作答少</span>
        {[0, 1, 2, 3, 4].map((level) => <span key={level} className={styles.heatSwatch} data-intensity={level} />)}
        <span>多</span>
      </div>
      <div className={styles.dateDetails}>
        <label className={styles.datePicker}>
          <span>查看日期</span>
          <input type="date" value={selected.date} min={firstDay} max={today.date} onChange={(event) => {
            const index = days.findIndex(({ date }) => date === event.target.value);
            if (index >= 0) select(index, false);
          }} />
        </label>
        <p className={styles.screenReader} role="status">{dayDescription(selected)}</p>
        <DailyMetrics day={selected} />
      </div>
    </section>
  );
}

function CategoryItems({ group, status }: { group: Category; status: ItemState }) {
  const [page, setPage] = useState(0);
  const items = group.items.filter((item) => item.state === status);
  const pageCount = Math.ceil(items.length / PAGE_SIZE);
  const displayedPage = Math.min(page, Math.max(0, pageCount - 1));

  if (items.length === 0) return <p className="muted">暂无条目。</p>;

  return (
    <>
      <ul className={styles.itemList} aria-label={`${group.label}${STATUS_LABELS[status]}条目`}>
        {items.slice(displayedPage * PAGE_SIZE, (displayedPage + 1) * PAGE_SIZE).map(({ detail, id, label }) => (
          <li key={id}>
            <span lang="ja">{label}</span>
            {detail && <span className="muted" lang={group.id === "words" ? "ja" : undefined}>{detail}</span>}
          </li>
        ))}
      </ul>
      {pageCount > 1 && (
        <div className={styles.itemPagination}>
          <button className="button minimal" type="button" disabled={displayedPage === 0} onClick={() => setPage(displayedPage - 1)}>上一页</button>
          <span className="muted" role="status">{displayedPage + 1} / {pageCount} 页</span>
          <button className="button minimal" type="button" disabled={displayedPage + 1 >= pageCount} onClick={() => setPage(displayedPage + 1)}>下一页</button>
        </div>
      )}
    </>
  );
}

function ProgressCategory({ group }: { group: Category }) {
  const fullyUnavailable = group.total > 0 && group.unavailable === group.total;
  const initialStatus = (["learning", "unlearned", "mastered", "unavailable"] as const)
    .find((state) => group[state] > 0) ?? "unlearned";
  const [status, setStatus] = useState<ItemState>(initialStatus);
  const statuses = ITEM_STATES.filter((state) => state !== "unavailable" || group.unavailable > 0);

  return (
    <details className={`panel ${styles.category}`}>
      <summary className={styles.categorySummary}>
        <span className={styles.categoryName}>{group.label}</span>
        <span className="muted">{fullyUnavailable ? "待开放评估" : `${group.mastered} / ${group.total} 已掌握`}</span>
      </summary>
      <div className={styles.categoryBody}>
        {!fullyUnavailable && group.dimensions.map(({ label, mastered, total }) => (
          <div key={label}>
            <div className="meter-label"><span>{label}</span><span>{mastered} / {total}</span></div>
            <progress className="meter" max={total || 1} value={mastered} aria-label={`${group.label}${label}掌握量`} />
          </div>
        ))}
        {group.wordPractice && (
          <p>
            在可同时验证的词里，{group.wordPractice.dimension}比{group.wordPractice.comparedWith}少掌握 {group.wordPractice.fewer} 个义项。
            {" "}<Link href={`/starter/review?focus=${encodeURIComponent(group.wordPractice.dimension)}`}>练习{group.wordPractice.dimension}</Link>
          </p>
        )}
        {fullyUnavailable ? <p className="muted">下列条目来自课程参考清单，独立掌握评估待开放。</p> : (
          <div className={styles.statusFilters} role="group" aria-label={`${group.label}学习状态`}>
            {statuses.map((state) => (
              <button key={state} type="button" aria-pressed={status === state} onClick={() => setStatus(state)}>
                <span>{STATUS_LABELS[state]}</span><strong>{group[state]}</strong>
              </button>
            ))}
          </div>
        )}
        <CategoryItems key={status} group={group} status={status} />
      </div>
    </details>
  );
}

function KanaPhase({ phase, katakana = false }: { phase: LearningPhases["kana"]; katakana?: boolean }) {
  const { total, recognitionVerified, listeningVerified, exitPassed, levelReady, kanaGraduated } = phase;
  const exitStatus = exitPassed ? "已通过" : "可参加";
  const headingId = katakana ? "katakana-progress-heading" : "kana-progress-heading";
  const heading = katakana ? "片假名入门" : "假名入门";
  const script = katakana ? "片假名" : "平假名";
  return (
    <section className="panel stack" aria-labelledby={headingId}>
      <h2 id={headingId}>{heading}{kanaGraduated && "已完成"}</h2>
      {([[`${script}认读`, recognitionVerified], [`${script}听辨`, listeningVerified]] as const).map(([label, count]) => (
        <div key={label}>
          <div className="meter-label"><span>{label}已验证</span><span>{count} / {total}</span></div>
          <progress className="meter" max={total || 1} value={count} aria-label={`${label}已验证数量`} />
        </div>
      ))}
      {(levelReady || exitPassed) && <p className="muted">{katakana ? "入门验证" : "阶段测试"} {exitStatus}</p>}
    </section>
  );
}

function StarterPhase({ phase }: { phase: LearningPhases["starter"] }) {
  return (
    <section className="panel stack" aria-labelledby="starter-progress-heading">
      <h2 id="starter-progress-heading">起步课</h2>
      {phase?.eligible ? (
        <div>
          <div className="meter-label"><span>已完成课程</span><span>{phase.completed} / {phase.total} 课</span></div>
          <progress className="meter" max={phase.total || 1} value={phase.completed} aria-label="起步课已完成数量" />
        </div>
      ) : (
        <p className="muted">{phase ? "完成平假名学习后开放。" : "待开放"}</p>
      )}
    </section>
  );
}

function FormalStudyDimensions({ progress, level }: { progress?: FormalStudyProgress; level?: FormalStudyLevel }) {
  const dimensions = progress?.dimensions ?? [];
  const comparison = progress?.comparison;
  return <section className="panel stack" aria-labelledby="formal-dimensions-heading">
    <div className="overview-heading">
      <h2 id="formal-dimensions-heading">{level ? `${level} 课程能力` : "正式课程能力"}</h2>
      {dimensions.length > 0 && <span className="muted">已掌握 / 已评估</span>}
    </div>
    {dimensions.length ? dimensions.map(({ dimension, mastered, assessed }) => <div key={dimension}>
      <div className="meter-label"><span>{dimension}</span><span className="meter-count">{mastered} / {assessed}</span></div>
      <progress className="meter" value={mastered} max={assessed} aria-label={`${dimension}已掌握数量`} />
    </div>) : <p className="muted">完成正式课程练习后，这里会显示已评估的能力。</p>}
    {comparison && <p>在两项能力都独立考过的 {comparison.comparable} 项中，
      {comparison.weakness}比{comparison.strength}少掌握 {comparison.fewer} 项。</p>}
  </section>;
}

export function LearningProgressOverview({ activity, progress, phases, showLearningActivity, level, formalStudy }: {
  activity: LearningActivity;
  progress: N5Progress;
  phases: LearningPhases;
  showLearningActivity: boolean;
  level?: FormalStudyLevel;
  formalStudy?: FormalStudyProgress;
}) {
  const showBeginnerProgress = !level;
  const groups = level === "N5" ? progress.groups.filter(({ id }) => id !== "hiragana" && id !== "katakana")
    : showBeginnerProgress ? progress.groups.filter(({ id }) =>
      (id !== "hiragana" || !phases.kana.kanaGraduated) && (id !== "katakana" || !phases.katakana?.kanaGraduated)) : [];
  return (
    <div className={styles.overview}>
      {showBeginnerProgress && <KanaPhase phase={phases.kana} />}
      {showBeginnerProgress && <StarterPhase phase={phases.starter} />}
      {showBeginnerProgress && phases.katakana && <KanaPhase phase={phases.katakana} katakana />}
      {(formalStudy || level) && <FormalStudyDimensions progress={formalStudy} level={level} />}
      {showLearningActivity && <ActivityCalendar activity={activity} />}
      {showBeginnerProgress && phases.starter?.eligible && <>
        <StarterReplayView />
        <Link className="button full" href="/starter/concepts">打开起步手册</Link>
      </>}
      <section className={styles.categories} aria-labelledby="progress-categories-heading">
        <h2 id="progress-categories-heading">{groups.length > 0 ? "按内容查看" : "工具与速查"}</h2>
        {groups.map((group) => <ProgressCategory key={group.id} group={group} />)}
        <div className={`panel ${styles.category}`}>
          <Link className={`${styles.categorySummary} ${styles.categoryLink}`} href="/kana">
            <span className={styles.categoryName}>五十音图</span>
          </Link>
        </div>
      </section>
      <OutsideInputReminder />
    </div>
  );
}
