import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { requireSession, RequestError, route } from "../../../../../server/http.ts";
import { getLearningCycle } from "../../../../../server/learning.ts";
import { parseRange } from "../../../../../web/byte-range.ts";

export const runtime = "nodejs";
type AudioContext = { params: Promise<{ question: string }> };

const sendAudio = route(async (request: Request, { params }: AudioContext) => {
  const { userId } = requireSession(request);
  const { question } = await params;
  const example = new URL(request.url).searchParams.get("example");
  if (example !== null && example !== "particle") throw new RequestError(404, "音频未找到。");
  const asset = getLearningCycle().audioFile(userId, question, example ?? undefined);
  const path = example === "particle" ? /^audio\/n5\/[a-z0-9._-]+\.mp3$/ : /^audio\/kana\/[a-z0-9._-]+\.mp3$/;
  if (!asset || !path.test(asset)) {
    throw new RequestError(404, "音频未找到。");
  }

  let body = new Uint8Array(readFileSync(resolve("content", asset)));
  const headers = new Headers({ "Content-Type": "audio/mpeg", "Accept-Ranges": "bytes", "Cache-Control": "private, no-store" });
  let status = 200;
  const rangeHeader = request.headers.get("range");
  if (rangeHeader) {
    const range = parseRange(rangeHeader, body.length);
    if (!range) {
      headers.set("Content-Range", `bytes */${body.length}`);
      return new Response(null, { status: 416, headers });
    }
    headers.set("Content-Range", `bytes ${range.start}-${range.end}/${body.length}`);
    body = body.subarray(range.start, range.end + 1);
    status = 206;
  }
  headers.set("Content-Length", String(body.length));
  return new Response(request.method === "HEAD" ? null : body, { status, headers });
});

export const GET = sendAudio;
export const HEAD = sendAudio;
