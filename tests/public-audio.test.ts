import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { GET, HEAD } from "../src/app/audio/[category]/[file]/route.ts";

process.env.CURVE_CONTENT_SCOPE = "trial";

function context(category: string, file: string) {
  return { params: Promise.resolve({ category, file }) };
}

test("网站根目录的假名和例句音频可直接播放", async () => {
  for (const [category, file] of [["kana", "cosyvoice-u3042.mp3"], ["n5", "s.n5.w.001.mp3"]]) {
    const response = await GET(new Request(`http://localhost/audio/${category}/${file}`), context(category, file));
    const expected = readFileSync(new URL(`../content/audio/${category}/${file}`, import.meta.url));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "audio/mpeg");
    assert.equal(response.headers.get("accept-ranges"), "bytes");
    assert.equal(response.headers.get("content-length"), String(expected.length));
    assert.match(response.headers.get("cache-control") ?? "", /^public\b/);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), expected);
  }
});

test("音频支持 HEAD 和单段 Range", async () => {
  const url = "http://localhost/audio/kana/cosyvoice-u3042.mp3";
  const file = context("kana", "cosyvoice-u3042.mp3");
  const expected = readFileSync(new URL("../content/audio/kana/cosyvoice-u3042.mp3", import.meta.url));

  const head = await HEAD(new Request(url, { method: "HEAD" }), file);
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("content-length"), String(expected.length));
  assert.equal((await head.arrayBuffer()).byteLength, 0);

  const part = await GET(new Request(url, { headers: { Range: "bytes=4-7" } }), file);
  assert.equal(part.status, 206);
  assert.equal(part.headers.get("content-range"), `bytes 4-7/${expected.length}`);
  assert.equal(part.headers.get("content-length"), "4");
  assert.deepEqual(Buffer.from(await part.arrayBuffer()), expected.subarray(4, 8));

  const invalid = await GET(new Request(url, { headers: { Range: `bytes=${expected.length}-` } }), file);
  assert.equal(invalid.status, 416);
  assert.equal(invalid.headers.get("content-range"), `bytes */${expected.length}`);
});

test("公开音频地址只读取允许的目录和 MP3 文件", async () => {
  for (const [category, file] of [
    ["kana", "missing.mp3"], ["n5", "vocabulary.json"], ["kana", "../n5/s.n5.w.001.mp3"],
    ["kana", String.raw`..\n5\s.n5.w.001.mp3`], ["..", "cosyvoice-u3042.mp3"],
  ]) {
    const response = await GET(new Request("http://localhost/audio/test"), context(category, file));
    assert.equal(response.status, 404, `${category}/${file}`);
  }
});
