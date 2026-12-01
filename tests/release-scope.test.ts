import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { GET, HEAD } from "../src/app/audio/[category]/[file]/route.ts";
import { buildKanaChart } from "../src/app/kana/chart-data.ts";
import { loadContent } from "../src/content/load.ts";
import {
  isLegacyKanaAudioFilename, legacyKanaAudioPath, releasedKanaAudioPath, trialContentEnabled,
} from "../src/content/release-scope.ts";

async function inScope<T>(scope: string | undefined, body: () => T | Promise<T>) {
  const original = process.env.CURVE_CONTENT_SCOPE;
  try {
    if (scope === undefined) delete process.env.CURVE_CONTENT_SCOPE;
    else process.env.CURVE_CONTENT_SCOPE = scope;
    return await body();
  } finally {
    if (original === undefined) delete process.env.CURVE_CONTENT_SCOPE;
    else process.env.CURVE_CONTENT_SCOPE = original;
  }
}

test("只有显式试用使用当前地址，缺省和错误配置只公开兼容地址", async () => {
  for (const [scope, enabled] of [[undefined, false], ["trial", true], ["published", false], ["", false], ["unexpected", false]] as const) {
    await inScope(scope, () => {
      assert.equal(trialContentEnabled(), enabled);
      for (const [current, legacy] of [
        ["audio/kana/cosyvoice-u3048-r2.mp3", "audio/kana/u3048.mp3"],
        ["audio/kana/cosyvoice-u304a-r2.mp3", "audio/kana/u304a.mp3"],
        ["audio/kana/cosyvoice-u3078-r3.mp3", "audio/kana/u3078.mp3"],
      ]) {
        assert.equal(legacyKanaAudioPath(current), legacy);
        assert.equal(releasedKanaAudioPath(current), enabled ? current : legacy);
        assert.equal(releasedKanaAudioPath(legacy), legacy);
        assert.equal(legacyKanaAudioPath(`/${current}`), `/${legacy}`);
      }
    });
  }
});

test("五十音图的 71 个单音和 15 组辨音在两种范围都有对应文件", async () => {
  const { knowledgePoints, kanaDiscrimination } = loadContent();
  const chart = buildKanaChart(knowledgePoints);
  const entries = [...chart.basic, ...chart.marked].flatMap(({ cells }) => cells)
    .filter((cell) => cell !== null).concat(chart.nasal);
  assert.equal(entries.length, 71);
  assert.equal(kanaDiscrimination.length, 15);
  for (const scope of ["published", "trial"]) {
    await inScope(scope, () => {
      const expected = (path: string) => scope === "trial" ? path :
        path.replace(/cosyvoice-(.+?)(?:-r[1-9]\d*)?\.mp3$/u, "$1.mp3");
      for (const { hiragana, audio } of entries) {
        const path = releasedKanaAudioPath(audio);
        assert.equal(path, expected(audio), hiragana);
        if (scope === "published") {
          assert.equal(path, `/audio/kana/u${hiragana.codePointAt(0)!.toString(16)}.mp3`);
          assert.ok(isLegacyKanaAudioFilename(path.split("/").at(-1)!));
        }
        assert.ok(existsSync(new URL(`../content${path}`, import.meta.url)), path);
      }
      for (const { options } of kanaDiscrimination) {
        for (const { audio } of options) {
          assert.ok(audio);
          const path = releasedKanaAudioPath(audio);
          assert.equal(path, expected(audio));
          assert.ok(existsSync(new URL(`../content/${path}`, import.meta.url)), path);
          if (scope === "published") assert.ok(isLegacyKanaAudioFilename(path.split("/").at(-1)!));
        }
      }
    });
  }
});

test("公开播放地址遵守发布范围，限制的录音用 HEAD 请求也不可读", async () => {
  for (const scope of [undefined, "published", "trial", "invalid"] as const) {
    await inScope(scope, async () => {
      for (const [category, file, visibleDuringRelease] of [
        ["kana", "u3078.mp3", true],
        ["kana", "kd.vowel_length.01.1.mp3", true],
        ["kana", "cosyvoice-u3078.mp3", false],
        ["kana", "cosyvoice-u3078-r2.mp3", false],
        ["kana", "cosyvoice-u3078-r3.mp3", false],
        ["kana", "cosyvoice-u3048-r2.mp3", false],
        ["kana", "cosyvoice-u304a-r2.mp3", false],
        ["kana", "cosyvoice-kd.vowel_length.01.1.mp3", false],
        ["n5", "s.n5.w.005.mp3", false],
      ] as const) {
        const context = { params: Promise.resolve({ category, file }) };
        const url = `http://localhost/audio/${category}/${file}`;
        const visible = scope === "trial" || visibleDuringRelease;
        const head = await HEAD(new Request(url, { method: "HEAD" }), context);
        const part = await GET(new Request(url, { headers: { Range: "bytes=0-15" } }), context);
        assert.equal(head.status, visible ? 200 : 404, `${scope} HEAD ${file}`);
        assert.equal(part.status, visible ? 206 : 404, `${scope} GET ${file}`);
        if (visible) {
          const expected = readFileSync(new URL(`../content/audio/${category}/${file}`, import.meta.url)).subarray(0, 16);
          assert.deepEqual(Buffer.from(await part.arrayBuffer()), expected);
        }
      }
    });
  }
});
