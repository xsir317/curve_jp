import { z } from "zod";

export type RuntimeSpeech = {
  synthesize(input: { text: string; reading: string; spoken?: string }): Promise<Uint8Array>;
};

const synthesisPath = "/api/v1/services/audio/tts/SpeechSynthesizer";
const resultHost = "dashscope-result-bj.oss-cn-beijing.aliyuncs.com";
const workspaceHost = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.cn-beijing\.maas\.aliyuncs\.com$/u;
const ssmlVoices = new Set(["loongyuuna_v2", "loongyuuma_v2"]);
const kanaPattern = /^[\p{Script=Hiragana}\p{Script=Katakana}ー、。！？!?・…\p{Zs}]+$/u;
const hasKana = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
const maxCharacters = 300;
const maxMetadataBytes = 65_536;
const maxAudioBytes = 2_000_000;
const timeoutMs = 20_000;

const SynthesisResult = z.object({
  output: z.object({ finish_reason: z.literal("stop"), audio: z.object({ url: z.string() }) }),
});

class RuntimeSpeechError extends Error {}

const xmlEntities: Readonly<Record<string, string>> = {
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;",
};

function escapeXml(value: string) {
  return value.replace(/[&<>"']/gu, (character) => xmlEntities[character]);
}

function validatedKana(value: string) {
  const kana = value.normalize("NFC").trim();
  if (kana.length > maxCharacters || !kanaPattern.test(kana) || !hasKana.test(kana)) {
    throw new RuntimeSpeechError("配音注音须为完整的日语假名。");
  }
  return kana;
}

function synthesisText(input: Parameters<RuntimeSpeech["synthesize"]>[0], supportsSsml: boolean) {
  const written = input.text.trim();
  if (!written || written.length > maxCharacters || /[\x00-\x08\x0B\x0C\x0E-\x1F]/u.test(written)) {
    throw new RuntimeSpeechError("配音正文为空、过长或含无效字符。");
  }
  validatedKana(input.reading);
  if (input.spoken === undefined) return { text: written };
  const spoken = validatedKana(input.spoken);
  if (!supportsSsml) return { text: spoken };
  return { text: `<speak><sub alias="${escapeXml(spoken)}">${escapeXml(written)}</sub></speak>`, enable_ssml: true };
}

function downloadUrl(value: string) {
  const url = URL.parse(value);
  if (!url || (url.protocol !== "https:" && url.protocol !== "http:") || url.hostname !== resultHost ||
      url.username || url.password || url.port || url.hash || url.pathname === "/") {
    throw new RuntimeSpeechError("配音服务返回了无效的下载地址。");
  }
  // The provider sometimes returns an HTTP URL for its public OSS endpoint.
  url.protocol = "https:";
  return url;
}

async function fetchBounded(fetcher: typeof fetch, url: URL, options: RequestInit, label: string, maximumBytes: number) {
  let response: Response;
  try {
    response = await fetcher(url, { ...options, redirect: "error" });
  } catch {
    throw new RuntimeSpeechError(`${label}无法连接或超时。`);
  }
  if (!response.ok) {
    void response.body?.cancel().catch(() => undefined);
    throw new RuntimeSpeechError(`${label} HTTP ${response.status}。`);
  }
  if (!response.body) throw new RuntimeSpeechError(`${label}未返回数据。`);
  if (Number(response.headers.get("content-length")) > maximumBytes) {
    void response.body.cancel().catch(() => undefined);
    throw new RuntimeSpeechError(`${label}超过大小上限。`);
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maximumBytes) {
        void reader.cancel().catch(() => undefined);
        throw new RuntimeSpeechError(`${label}超过大小上限。`);
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof RuntimeSpeechError) throw error;
    throw new RuntimeSpeechError(`${label}中断或超时。`);
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, length);
}

function isMp3(bytes: Buffer) {
  let frame = 0;
  if (bytes.subarray(0, 3).toString() === "ID3") {
    const size = bytes.subarray(6, 10);
    if (size.length !== 4 || size.some((byte) => byte > 127)) return false;
    frame = 10 + size.reduce((offset, byte) => (offset << 7) + byte, 0);
  }
  return bytes.length > frame + 128 && bytes[frame] === 255 && (bytes[frame + 1] & 224) === 224;
}

export function createRuntimeSpeech(
  env: Readonly<Record<string, string | undefined>> = process.env,
  fetcher: typeof fetch = fetch,
): RuntimeSpeech | null {
  const model = env.CURVE_RUNTIME_TTS_MODEL?.trim();
  const voice = env.CURVE_RUNTIME_TTS_VOICE?.trim();
  const key = env.DASHSCOPE_API_KEY?.trim();
  if (model !== "cosyvoice-v2" || !voice || (voice !== "loongtomoka_v2" && !ssmlVoices.has(voice)) || !key) return null;

  const space = env.DASHSCOPE_SPACE_ID?.trim();
  const host = env.DASHSCOPE_HOST?.trim() || (space ? `${space}.cn-beijing.maas.aliyuncs.com` : "");
  const origin = URL.parse(host.includes("://") ? host : `https://${host}`);
  if (!origin || origin.protocol !== "https:" || !workspaceHost.test(origin.hostname) || origin.username || origin.password ||
      origin.port || origin.pathname !== "/" || origin.search || origin.hash) return null;

  const endpoint = new URL(synthesisPath, origin);
  return {
    async synthesize(input) {
      const { text, enable_ssml } = synthesisText(input, ssmlVoices.has(voice));
      const signal = AbortSignal.timeout(timeoutMs);
      const metadata = await fetchBounded(fetcher, endpoint, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model, input: {
          text, voice, format: "mp3", sample_rate: 24_000, language_hints: ["ja"], enable_ssml, enable_aigc_tag: true,
        } }),
        signal,
      }, "配音合成", maxMetadataBytes);

      let url: string;
      try {
        url = SynthesisResult.parse(JSON.parse(metadata.toString("utf8"))).output.audio.url;
      } catch {
        throw new RuntimeSpeechError("配音服务未返回录音地址。");
      }
      const audio = await fetchBounded(fetcher, downloadUrl(url), { signal }, "录音下载", maxAudioBytes);
      if (!isMp3(audio)) throw new RuntimeSpeechError("配音服务未返回有效的 MP3。");
      return audio;
    },
  };
}
