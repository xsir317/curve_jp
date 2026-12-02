import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { loadContent } from "../../../../content/load.ts";
import { isLegacyKanaAudioFilename, studyContentForScope, trialContentEnabled } from "../../../../content/release-scope.ts";
import { mp3Response } from "../../../../web/mp3-response.ts";

export const runtime = "nodejs";

type AudioContext = { params: Promise<{ category: string; file: string }> };

let trialN5Audio: ReadonlySet<string> | undefined;
function availableN5Audio() {
  if (!trialN5Audio) {
    const { materials, vocabularyAudio } = studyContentForScope(loadContent(), "trial");
    trialN5Audio = new Set([
      ...materials.flatMap(({ audio }) => audio ? [audio] : []),
      ...vocabularyAudio.map(({ audio }) => audio),
    ]);
  }
  return trialN5Audio;
}

export async function GET(request: Request, { params }: AudioContext): Promise<Response> {
  const { category, file } = await params;
  if ((category !== "kana" && category !== "n5") || !/^[a-z0-9][a-z0-9._-]*\.mp3$/.test(file)) {
    return new Response(null, { status: 404 });
  }
  if (!trialContentEnabled() && (category !== "kana" || !isLegacyKanaAudioFilename(file))) {
    return new Response(null, { status: 404 });
  }
  if (category === "n5" && !availableN5Audio().has("audio/n5/" + file)) {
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
