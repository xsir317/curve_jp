import { FixedListeningId, FixedRecordingVersion } from "../../../../../../content/fixed-listening.ts";
import { checkAudioAccessRate } from "../../../../../../server/access-limits.ts";
import { audioAssetId } from "../../../../../../server/audio-asset.ts";
import { getFixedListening } from "../../../../../../server/fixed-listening.ts";
import { RequestError, requireSession, route } from "../../../../../../server/http.ts";
import { mp3Response } from "../../../../../../web/mp3-response.ts";

export const runtime = "nodejs";

type AudioContext = { params: Promise<{ material: string; version: string }> };

export const GET = route(async (request: Request, { params }: AudioContext) => {
  const { userId, profile } = requireSession(request, "audio");
  if (!profile) throw new RequestError(409, "请先完成学习设置。");
  const { material, version } = await params;
  if (!FixedListeningId.safeParse(material).success || !FixedRecordingVersion.safeParse(version).success) {
    return new Response(null, { status: 404 });
  }
  const body = await getFixedListening()?.audio(userId, material, version,
    (asset) => checkAudioAccessRate(userId, audioAssetId(asset), request.method));
  if (!body) return new Response(null, { status: 404 });
  return mp3Response(request, body, "private, no-store");
});

export const HEAD = GET;
