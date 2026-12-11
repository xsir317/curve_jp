"use client";

import { useState } from "react";
import type { MediaRecommendation } from "../../content/media-recommendations.ts";
import {
  filterMediaRecommendations,
  listeningDifficulties,
  listeningDifficultyLabels,
  mediaCategories,
  mediaTags,
  type MediaFilters,
} from "../../domain/media-recommendations.ts";
import styles from "./media.module.css";

const defaultFilters: MediaFilters = { category: "all", tags: [], listeningDifficulty: "all" };
const categories = Object.keys(mediaCategories) as MediaFilters["category"][];

function WorkCard({ work }: { work: MediaRecommendation }) {
  const category = work.format === "other" ? mediaCategories.other : work.medium === "animation"
    ? (work.format === "film" ? "动画电影" : "动漫")
    : (work.format === "film" ? "电影" : "日剧");

  return (
    <article className={styles.card}>
      <div className={styles.workMeta}>
        <span>{category}</span>
        {work.listeningDifficulty && <span>听力{listeningDifficultyLabels[work.listeningDifficulty]}</span>}
      </div>
      <h3>{work.titleZh}</h3>
      {work.titleJa !== work.titleZh && <p lang="ja" className={styles.japaneseTitle}>{work.titleJa}</p>}
      <ul className={styles.tags} aria-label="题材">
        {work.tags.map((tag) => <li key={tag}>{tag}</li>)}
      </ul>
      {work.viewingStatus === "unwatched" && <p className={styles.viewingStatus}>未完整观看 · 参考公开评价</p>}
      <p>{work.description}</p>
      {work.douban && (
        <p className={styles.linkRow}>
          <a href={work.douban.url}>豆瓣 {work.douban.score.toFixed(1)}</a>
          <span>{work.douban.checkedOn} 查询</span>
        </p>
      )}
      {work.watchLinks && work.watchLinks.length > 0 && (
        <p className={styles.linkRow}>
          <span>正版观看</span>
          {work.watchLinks.map(({ label, url }) => <a href={url} key={url}>{label}</a>)}
        </p>
      )}
      {work.sources && work.sources.length > 0 && (
        <p className={styles.linkRow}>
          <span>参考来源</span>
          {work.sources.map(({ label, url }) => <a href={url} key={url}>{label}</a>)}
        </p>
      )}
    </article>
  );
}

export function MediaCatalog({ works }: { works: readonly MediaRecommendation[] }) {
  const [filters, setFilters] = useState(defaultFilters);
  const filteredWorks = filterMediaRecommendations(works, filters);
  const hasFilters = filters.category !== "all" || filters.tags.length > 0 || filters.listeningDifficulty !== "all";

  function toggleTag(tag: MediaFilters["tags"][number]) {
    setFilters((current) => ({
      ...current,
      tags: current.tags.includes(tag) ? current.tags.filter((value) => value !== tag) : [...current.tags, tag],
    }));
  }

  return (
    <>
      <div className={styles.filters}>
        <fieldset className={styles.filterGroup}>
          <legend className="sr-only">类型</legend>
          <div className={`${styles.choices} ${styles.categoryChoices}`}>
            {categories.map((category) => (
              <label className={styles.choice} key={category}>
                <input type="radio" name="media-category" value={category} checked={filters.category === category}
                  onChange={() => setFilters((current) => ({ ...current, category }))} />
                <span>{mediaCategories[category]}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className={styles.filterEnd}>
          <label className={styles.difficulty}>
            <span>听力难度</span>
            <select value={filters.listeningDifficulty} onChange={(event) => {
              const listeningDifficulty = event.currentTarget.value as MediaFilters["listeningDifficulty"];
              setFilters((current) => ({ ...current, listeningDifficulty }));
            }}>
              <option value="all">不限</option>
              {listeningDifficulties.map((level) => (
                <option key={level} value={level}>{listeningDifficultyLabels[level]}</option>
              ))}
            </select>
          </label>
          {hasFilters && <button type="button" className={styles.reset} onClick={() => setFilters(defaultFilters)}>清除筛选</button>}
        </div>
        <details className={styles.tagDisclosure}>
          <summary>{filters.tags.length > 0 ? `题材筛选（已选 ${filters.tags.length} 项）` : "题材筛选"}</summary>
          <fieldset className={styles.filterGroup} aria-describedby="media-tag-hint">
            <legend className="sr-only">题材</legend>
            <p id="media-tag-hint" className={styles.hint}>可多选，作品需符合全部所选题材。</p>
            <div className={styles.choices}>
              {mediaTags.map((tag) => (
                <label className={styles.choice} key={tag}>
                  <input type="checkbox" checked={filters.tags.includes(tag)} onChange={() => toggleTag(tag)} />
                  <span>{tag}</span>
                </label>
              ))}
            </div>
          </fieldset>
        </details>
      </div>

      <section aria-labelledby="media-results-heading">
        <div className={styles.resultHeader}>
          <h2 id="media-results-heading">作品清单</h2>
          <p role="status">{filteredWorks.length} 部作品</p>
        </div>
        {filteredWorks.length > 0 ? (
          <ul className={styles.results}>
            {filteredWorks.map((work) => <li key={work.id}><WorkCard work={work} /></li>)}
          </ul>
        ) : (
          <p className={styles.empty}>{works.length ? "没有符合这些条件的作品。" : "作品清单整理中。"}</p>
        )}
      </section>
    </>
  );
}
