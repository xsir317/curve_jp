import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { createMobileProbeServer } from "../src/web/mobile-probe.ts";

test("手机兼容页通过同源地址提供页面、输入脚本和音频", async (context) => {
  const server = createMobileProbeServer();
  context.after(() => new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${address.port}`;

  const page = await fetch(origin);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<html lang="zh-CN">/);
  const script = await fetch(`${origin}/japanese-input.js`);
  assert.equal(script.status, 200);
  const inputScript = await script.text();
  assert.match(inputScript, /bindJapaneseInput/);
  assert.match(inputScript, /from "\.\.\/domain\/japanese-input\.js"/);
  const translator = await fetch(new URL("../domain/japanese-input.js", script.url));
  assert.equal(translator.status, 200);
  const translatorScript = await translator.text();
  assert.match(translatorScript, /export function transliterateJapaneseInput/);
  assert.match(translatorScript, /from "\/vendor\/wanakana\.js"/);
  const dependency = await fetch(`${origin}/vendor/wanakana.js`);
  assert.match(dependency.headers.get("content-type") ?? "", /javascript/);
  await dependency.arrayBuffer();

  const full = await fetch(`${origin}/audio/short.mp3`);
  const original = Buffer.from(await full.arrayBuffer());
  assert.ok(original.length > 1_000);
  assert.equal(full.headers.get("content-type"), "audio/mpeg");

  const ranged = await fetch(`${origin}/audio/short.mp3`, { headers: { Range: "bytes=0-63" } });
  assert.equal(ranged.status, 206);
  assert.equal(ranged.headers.get("content-range"), `bytes 0-63/${original.length}`);
  assert.deepEqual(Buffer.from(await ranged.arrayBuffer()), original.subarray(0, 64));

  const suffix = await fetch(`${origin}/audio/short.mp3`, { headers: { Range: "bytes=-4" } });
  assert.equal(suffix.status, 206);
  assert.deepEqual(Buffer.from(await suffix.arrayBuffer()), original.subarray(-4));

  const invalid = await fetch(`${origin}/audio/short.mp3`, { headers: { Range: "bytes=999999-" } });
  assert.equal(invalid.status, 416);
  assert.equal(invalid.headers.get("content-range"), `bytes */${original.length}`);
  await invalid.arrayBuffer();

  const head = await fetch(`${origin}/audio/short.mp3`, { method: "HEAD" });
  assert.equal(head.headers.get("content-length"), String(original.length));
  assert.equal((await head.arrayBuffer()).byteLength, 0);

  const missing = await fetch(`${origin}/unmapped`);
  assert.equal(missing.status, 404);
  await missing.arrayBuffer();
});
