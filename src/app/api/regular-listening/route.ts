import { z } from "zod";
import { FixedListeningId, FixedRecordingVersion } from "../../../content/fixed-listening.ts";
import { getFixedListening } from "../../../server/fixed-listening.ts";
import { json, requestJson, RequestError, requireSession, route } from "../../../server/http.ts";

export const runtime = "nodejs";

const Recording = z.strictObject({ materialId: FixedListeningId, version: FixedRecordingVersion });

function access(request: Request) {
  const { userId, profile } = requireSession(request);
  if (!profile) throw new RequestError(409, "请先完成学习设置。");
  const listening = getFixedListening();
  if (!listening) throw new RequestError(404, "固定听力暂未开放。");
  return { userId, listening };
}

export const GET = route((request: Request) => {
  const { userId, listening } = access(request);
  const query = new URL(request.url).searchParams;
  const { materialId, version } = Recording.parse({ materialId: query.get("materialId"), version: query.get("version") });
  const text = listening.reveal(userId, materialId, version);
  if (!text) throw new RequestError(404, "请先听完当前版本的录音。");
  return json(text);
});

export const POST = route(async (request: Request) => {
  const { userId, listening } = access(request);
  const { materialId, version } = Recording.parse(await requestJson(request));
  if (!listening.record(userId, materialId, version)) throw new RequestError(404, "这个版本的固定听力暂未开放。");
  const playedAt = listening.view(userId).materials.find(({ id }) => id === materialId)?.playedAt;
  if (!playedAt) throw new RequestError(409, "请重新打开固定听力。");
  return json({ playedAt });
});
