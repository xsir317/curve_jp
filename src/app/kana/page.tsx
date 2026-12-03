import type { Metadata } from "next";
import { getKanaChart } from "../../server/kana-chart.ts";
import { KanaChart } from "./kana-chart.tsx";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "日语五十音图 · Curve",
  description: "带平假名、片假名、字源和单音播放的日语五十音图，可打印为 A4。",
};

export default function KanaChartPage() {
  return <KanaChart {...getKanaChart()} />;
}
