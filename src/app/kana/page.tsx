import type { Metadata } from "next";
import { loadContent } from "../../content/load.ts";
import { releasedKanaAudioPath, resolveContentScope } from "../../content/release-scope.ts";
import { buildKanaChart } from "./chart-data.ts";
import { KanaChart } from "./kana-chart.tsx";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "日语五十音图 · Curve",
  description: "带平假名、片假名、字源和单音播放的日语五十音图，可打印为 A4。",
};

export default function KanaChartPage() {
  const scope = resolveContentScope();
  const knowledgePoints = loadContent().knowledgePoints.map((item) =>
    item.type === "kana" && item.audio ? { ...item, audio: releasedKanaAudioPath(item.audio, scope) } : item);
  return <KanaChart {...buildKanaChart(knowledgePoints)} />;
}
