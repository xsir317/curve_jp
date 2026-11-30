import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { isLegacyKanaAudioFilename, trialContentEnabled } from "../../../../content/release-scope.ts";
import { mp3Response } from "../../../../web/mp3-response.ts";

export const runtime = "nodejs";

type AudioContext = { params: Promise<{ category: string; file: string }> };

export async function GET(request: Request, { params }: AudioContext): Promise<Response> {
  const { category, file } = await params;
  if ((category !== "kana" && category !== "n5") || !/^[a-z0-9][a-z0-9._-]*\.mp3$/.test(file)) {
    return new Response(null, { status: 404 });
  }
  if (!trialContentEnabled() && (category !== "kana" || !isLegacyKanaAudioFilename(file))) {
    return new Response(null, { status: 404 });
  }

  try {
    const body = new Uint8Array(await readFile(resolve("content", "audio", category, file)));
    return mp3Response(request, body, "public, max-age=3600");
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
      return new Response(null, { status: 404 });
    }
    throw error;
  }
}

export const HEAD = GET;
