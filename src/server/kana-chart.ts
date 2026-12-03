import { loadContent } from "../content/load.ts";
import { releasedKanaAudioPath, resolveContentScope } from "../content/release-scope.ts";
import { buildKanaChart } from "../domain/kana-chart.ts";

export function getKanaChart() {
  const scope = resolveContentScope();
  const knowledgePoints = loadContent().knowledgePoints.map((item) =>
    item.type === "kana" && item.audio ? { ...item, audio: releasedKanaAudioPath(item.audio, scope) } : item);
  return buildKanaChart(knowledgePoints);
}
