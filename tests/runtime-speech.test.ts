import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createRuntimeSpeech } from "../src/server/runtime-speech.ts";

const base = {
  CURVE_RUNTIME_TTS_MODEL: "cosyvoice-v2",
  CURVE_RUNTIME_TTS_VOICE: "loongyuuna_v2",
  DASHSCOPE_API_KEY: "mock-bailian-api-key",
  DASHSCOPE_SPACE_ID: "curve-test-workspace",
};
const text = "今日は図書館へ行きます。";
const reading = "きょうはとしょかんへいきます。";
const spoken = "きょうわとしょかんえいきます。";
const resultUrl = "http://dashscope-result-bj.oss-cn-beijing.aliyuncs.com/pre/cosyvoice-v2/mock.mp3?Signature=mock";
const mp3 = readFileSync(new URL("../content/audio/kana/cosyvoice-u3042.mp3", import.meta.url));

function synthesis(url = resultUrl) {
  return Response.json({ output: { finish_reason: "stop", audio: { url, data: "" } } });
}

function transport(...responses: Array<Response | Error>) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetcher: typeof fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    const response = responses.shift();
    if (!response) throw new Error("unexpected mock request");
    if (response instanceof Error) throw response;
    return response;
  };
  return { calls, fetcher };
}

test("运行时语音需显式设置日本语音色、模型和北京工作空间", () => {
  const { calls, fetcher } = transport();
  assert.equal(createRuntimeSpeech({}, fetcher), null);
  assert.equal(createRuntimeSpeech({ ...base, CURVE_RUNTIME_TTS_MODEL: undefined }, fetcher), null);
  assert.equal(createRuntimeSpeech({ ...base, CURVE_RUNTIME_TTS_VOICE: "longanyang" }, fetcher), null);
  assert.equal(createRuntimeSpeech({ ...base, DASHSCOPE_API_KEY: undefined }, fetcher), null);
  assert.equal(createRuntimeSpeech({ ...base, DASHSCOPE_SPACE_ID: undefined }, fetcher), null);
  assert.equal(createRuntimeSpeech({ ...base, DASHSCOPE_HOST: "https://test.cn-beijing.maas.aliyuncs.com.bad.test" }, fetcher), null);
  assert.equal(createRuntimeSpeech({ ...base, DASHSCOPE_HOST: "http://test.cn-beijing.maas.aliyuncs.com" }, fetcher), null);
  assert.equal(createRuntimeSpeech({ ...base, DASHSCOPE_HOST: "https://test.cn-beijing.maas.aliyuncs.com/alternate" }, fetcher), null);
  assert.equal(calls.length, 0);
});

test("普通句按原文合成，临时地址只用 HTTPS 获取且不发送认证头", async () => {
  const { calls, fetcher } = transport(synthesis(), new Response(mp3));
  const adapter = createRuntimeSpeech(base, fetcher)!;
  assert.deepEqual(Buffer.from(await adapter.synthesize({ text, reading })), mp3);
  assert.equal(calls[0].url, "https://curve-test-workspace.cn-beijing.maas.aliyuncs.com/api/v1/services/audio/tts/SpeechSynthesizer");
  assert.equal(calls[0].init?.method, "POST");
  assert.equal(new Headers(calls[0].init?.headers).get("authorization"), "Bearer mock-bailian-api-key");
  const { model, input } = JSON.parse(String(calls[0].init?.body));
  assert.equal(model, "cosyvoice-v2");
  assert.equal(input.text, text);
  assert.equal(input.voice, "loongyuuna_v2");
  assert.equal(input.format, "mp3");
  assert.deepEqual(input.language_hints, ["ja"]);
  assert.equal(Boolean(input.enable_ssml), false);
  assert.equal(calls[1].url, resultUrl.replace("http:", "https:"));
  assert.equal(new Headers(calls[1].init?.headers).get("authorization"), null);
  assert.ok(calls[0].init?.signal && calls[0].init.signal === calls[1].init?.signal);
  assert.ok(calls.every(({ init }) => init?.redirect === "error"));
});

test("显式实音优先，SSML 音色使用别名，普通音色使用原样假名", async () => {
  const env = { ...base, DASHSCOPE_HOST: "configured.cn-beijing.maas.aliyuncs.com" };
  const { calls, fetcher } = transport(synthesis(), new Response(mp3), synthesis(), new Response(mp3));
  const ssml = createRuntimeSpeech(env, fetcher)!;
  await ssml.synthesize({ text: '今日<図書館>&"本"', reading, spoken });
  assert.equal(new URL(calls[0].url).hostname, env.DASHSCOPE_HOST);
  assert.deepEqual(JSON.parse(String(calls[0].init?.body)).input.text,
    '<speak><sub alias="きょうわとしょかんえいきます。">今日&lt;図書館&gt;&amp;&quot;本&quot;</sub></speak>');
  assert.equal(JSON.parse(String(calls[0].init?.body)).input.enable_ssml, true);

  const plain = createRuntimeSpeech({ ...env, CURVE_RUNTIME_TTS_VOICE: "loongtomoka_v2" }, fetcher)!;
  await plain.synthesize({ text, reading, spoken });
  assert.equal(JSON.parse(String(calls[2].init?.body)).input.text, spoken);
  assert.equal(Boolean(JSON.parse(String(calls[2].init?.body)).input.enable_ssml), false);
});

test("已核对的实音与正写相同时也显式送给语音引擎", async () => {
  const { calls, fetcher } = transport(synthesis(), new Response(mp3));
  const identical = "へやにみずがあります。";
  const written = "部屋に水があります。";
  await createRuntimeSpeech(base, fetcher)!.synthesize({ text: written, reading: identical, spoken: identical });
  assert.equal(JSON.parse(String(calls[0].init?.body)).input.text, `<speak><sub alias="${identical}">${written}</sub></speak>`);
});

test("无效注音不发出请求，未知地址及超限响应不会返回音频", async () => {
  const malformed = transport();
  await assert.rejects(createRuntimeSpeech(base, malformed.fetcher)!.synthesize({ text, reading, spoken: "は＆図書館" }), /假名/u);
  assert.equal(malformed.calls.length, 0);
  for (const url of [
    "https://example.test/audio.mp3",
    "https://dashscope-result-bj.oss-cn-beijing.aliyuncs.com.example.test/audio.mp3",
    "https://dashscope-result-bj.oss-cn-beijing.aliyuncs.com:8443/audio.mp3",
    "https://test@dashscope-result-bj.oss-cn-beijing.aliyuncs.com/audio.mp3",
  ]) {
    const badUrl = transport(synthesis(url));
    await assert.rejects(createRuntimeSpeech(base, badUrl.fetcher)!.synthesize({ text, reading }), /下载地址/u);
    assert.equal(badUrl.calls.length, 1);
  }
  const oversized = transport(synthesis(), new Response(new Uint8Array(2_000_001)));
  await assert.rejects(createRuntimeSpeech(base, oversized.fetcher)!.synthesize({ text, reading }), /超过/u);
  const oversizedMetadata = transport(new Response(new Uint8Array(65_537)));
  await assert.rejects(createRuntimeSpeech(base, oversizedMetadata.fetcher)!.synthesize({ text, reading }), /超过/u);
  const invalidAudio = transport(synthesis(), new Response("no MP3 here"));
  await assert.rejects(createRuntimeSpeech(base, invalidAudio.fetcher)!.synthesize({ text, reading }), /MP3/u);
});

test("合成和下载错误不披露第三方消息、临时签名或 API 密钥", async () => {
  const providerError = transport(new Response("mock-bailian-api-key", { status: 503 }));
  await assert.rejects(createRuntimeSpeech(base, providerError.fetcher)!.synthesize({ text, reading }),
    (error: Error) => error.message.includes("503") && !error.message.includes("mock-bailian-api-key"));
  const downloadError = transport(synthesis(), new Error("failed URL with Signature=mock"));
  await assert.rejects(createRuntimeSpeech(base, downloadError.fetcher)!.synthesize({ text, reading }),
    (error: Error) => error.message.includes("下载") && !error.message.includes("Signature"));
});

test("只有合成完成才读取暂存录音", async () => {
  const unfinished = transport(Response.json({ output: { finish_reason: "length", audio: { url: resultUrl } } }));
  await assert.rejects(createRuntimeSpeech(base, unfinished.fetcher)!.synthesize({ text, reading }), /录音地址/u);
  assert.equal(unfinished.calls.length, 1);
});
