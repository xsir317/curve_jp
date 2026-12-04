import { readFile } from "node:fs/promises";
import { loadContent } from "../../../../content/load.ts";
import { mountedN5AudioCategory, retainedContentAudioFile } from "../../../../content/n5-mounted-content.ts";
import { studyContentForScope, trialContentEnabled } from "../../../../content/release-scope.ts";
import { checkAudioAccessRate } from "../../../../server/access-limits.ts";
import { audioAssetId } from "../../../../server/audio-asset.ts";
import { requireSession, route, sessionToken } from "../../../../server/http.ts";
import { getKanaChart } from "../../../../server/kana-chart.ts";
import { getLearningCycle } from "../../../../server/learning.ts";
import { getN5StudyService } from "../../../../server/n5-study.ts";
import { getStarterConcepts } from "../../../../server/starter-concepts.ts";
import { getStarterStudy } from "../../../../server/starter-study.ts";
import { mp3Response } from "../../../../web/mp3-response.ts";

export const runtime = "nodejs";

type AudioContext = { params: Promise<{ category: string; file: string }> };

let chartAudio: ReadonlySet<string> | undefined;
function chartAudioAssets() {
  if (!chartAudio) {
    const { basic, marked, nasal } = getKanaChart();
    const cells = [...basic, ...marked].flatMap(({ cells }) => cells);
    chartAudio = new Set([...cells, nasal].flatMap((cell) => cell ? [audioAssetId(cell.audio)] : []));
  }
  return chartAudio;
}

let trialCourseAudio: ReadonlySet<string> | undefined;
function courseAudioAssets() {
  if (!trialCourseAudio) {
    const { kanaDiscrimination, materials, vocabularyAudio, n5Reference } = studyContentForScope(loadContent(), "trial");
    trialCourseAudio = new Set([
      ...kanaDiscrimination.flatMap(({ options }) => options.flatMap(({ audio }) => audio ? [audioAssetId(audio)] : [])),
      ...materials.flatMap(({ audio }) => audio ? [audio] : []),
      ...vocabularyAudio.map(({ audio }) => audio),
      ...(n5Reference?.concepts.flatMap(({ recordings }) => recordings.map(({ audio }) => audio)) ?? []),
    ]);
  }
  return trialCourseAudio;
}

function canPlayCourseAudio(userId: string, asset: string, category: string) {
  const kana = getLearningCycle();
  if (category === "kana" && kana.canPlayCourseAudio(userId, asset)) return true;
  if (kana.hasPassedExit(userId) &&
      (getStarterStudy().canPlayCourseAudio(userId, asset) || getStarterConcepts().canPlayCourseAudio(userId, asset))) return true;
  return getN5StudyService()?.canPlayCourseAudio(userId, asset) === true;
}

export const GET = route(async (request: Request, { params }: AudioContext) => {
  const { category, file } = await params;
  if ((category !== "kana" && category !== "n5" && category !== mountedN5AudioCategory) || !/^[a-z0-9][a-z0-9._-]*\.mp3$/.test(file)) {
    return new Response(null, { status: 404 });
  }
  const audio = `audio/${category}/${file}`;
  const asset = audioAssetId(audio);
  const trial = trialContentEnabled();
  const isPublic = category === "kana" && chartAudioAssets().has(asset) && (trial || audio === asset);
  if (!isPublic) {
    // A retained N5 study snapshot can still name a recording from the previous content version.
    const retained = category === mountedN5AudioCategory && /^[a-f0-9]{64}\.mp3$/u.test(file) && sessionToken(request);
    if (!trial || (!courseAudioAssets().has(asset) && !retained)) return new Response(null, { status: 404 });
    const { userId, profile } = requireSession(request, "audio");
    if (!profile || !canPlayCourseAudio(userId, asset, category)) return new Response(null, { status: 404, headers: { "Cache-Control": "private, no-store" } });
    checkAudioAccessRate(userId, asset, request.method);
  }

  try {
    const path = retainedContentAudioFile(audio);
    if (!path) return new Response(null, { status: 404 });
    const body = new Uint8Array(await readFile(path));
    return mp3Response(request, body, isPublic ? "public, max-age=3600" : "private, no-store");
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
      return new Response(null, { status: 404 });
    }
    throw error;
  }
});

export const HEAD = GET;
