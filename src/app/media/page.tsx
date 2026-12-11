import type { Metadata } from "next";
import Link from "next/link";
import { cache } from "react";
import { loadMediaRecommendations } from "../../content/media-recommendations.ts";
import { BrandMark } from "../brand-mark.tsx";
import { LearningNav } from "../learning-nav.tsx";
import { MediaCatalog } from "./media-catalog.tsx";
import styles from "./media.module.css";

export const dynamic = "force-dynamic";

const readCatalog = cache(loadMediaRecommendations);
const title = "日语影视推荐 · Curve";
const description = "按类型、题材和日语听力难度挑选日剧、电影、动漫和其他日语视频。";

export function generateMetadata(): Metadata {
  return {
    title,
    description,
    openGraph: { title, description, type: "website", siteName: "Curve" },
    robots: readCatalog().length === 0 ? { index: false, follow: true } : undefined,
  };
}

export default function MediaRecommendationsPage() {
  const works = readCatalog();
  return (
    <div className="app-shell wide-shell">
      <header className="top-bar dashboard-bar">
        <Link className="brand" href="/" aria-label="Curve 首页" prefetch={false}><BrandMark /></Link>
        <LearningNav screen="media" placement="desktop" />
        <Link className="button minimal" href="/settings">设置</Link>
      </header>
      <main className={`dashboard ${styles.page}`}>
        <header className="dashboard-title">
          <h1>日语影视推荐</h1>
          <p className="muted">{description}</p>
        </header>
        <MediaCatalog works={works} />
      </main>
      <LearningNav screen="media" placement="mobile" />
    </div>
  );
}
