import { parseRange } from "./byte-range.ts";

export function mp3Response(request: Request, body: Uint8Array<ArrayBuffer>, cacheControl: string): Response {
  const headers = new Headers({ "Content-Type": "audio/mpeg", "Accept-Ranges": "bytes", "Cache-Control": cacheControl });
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
}
