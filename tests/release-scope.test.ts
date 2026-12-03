import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { GET, HEAD } from "../src/app/audio/[category]/[file]/route.ts";
import { buildKanaChart } from "../src/domain/kana-chart.ts";
import { loadContent } from "../src/content/load.ts";
import {
  isLegacyKanaAudioFilename, legacyKanaAudioPath, releasedKanaAudioPath, studyContentForScope, trialContentEnabled,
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
    await inScope(scope, async () => {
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
        const file = path.split("/").at(-1)!;
        const head = await HEAD(new Request(`http://localhost${path}`, { method: "HEAD" }),
          { params: Promise.resolve({ category: "kana", file }) });
        assert.equal(head.status, 200, path);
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

test("匿名播放只开放对应发布范围的五十音图录音", async () => {
  for (const scope of [undefined, "published", "trial", "invalid"] as const) {
    await inScope(scope, async () => {
      for (const [category, file, releasedStatus, trialStatus] of [
        ["kana", "u3078.mp3", 200, 200],
        ["kana", "kd.vowel_length.01.1.mp3", 404, 401],
        ["kana", "cosyvoice-u3078.mp3", 404, 200],
        ["kana", "cosyvoice-u3078-r2.mp3", 404, 200],
        ["kana", "cosyvoice-u3078-r3.mp3", 404, 200],
        ["kana", "cosyvoice-u3048-r2.mp3", 404, 200],
        ["kana", "cosyvoice-u304a-r2.mp3", 404, 200],
        ["kana", "cosyvoice-kd.vowel_length.01.1.mp3", 404, 401],
        ["n5", "s.n5.w.005.mp3", 404, 401],
      ] as const) {
        const context = { params: Promise.resolve({ category, file }) };
        const url = `http://localhost/audio/${category}/${file}`;
        const status = scope === "trial" ? trialStatus : releasedStatus;
        const head = await HEAD(new Request(url, { method: "HEAD" }), context);
        const part = await GET(new Request(url, { headers: { Range: "bytes=0-15" } }), context);
        assert.equal(head.status, status, `${scope} HEAD ${file}`);
        assert.equal(part.status, status === 200 ? 206 : status, `${scope} GET ${file}`);
        if (status === 200) {
          const expected = readFileSync(new URL(`../content/audio/${category}/${file}`, import.meta.url)).subarray(0, 16);
          assert.deepEqual(Buffer.from(await part.arrayBuffer()), expected);
        }
      }
    });
  }
});

test("学习范围采用已审语料，已确认的起步课和假名助词例句保持可用", () => {
  const catalog = loadContent();
  const approved = [
    "s.starter.01.a", "s.starter.01.b", "s.starter.01.practice", "s.starter.02.a", "s.n5.w.049",
    "s.starter.02.practice", "s.starter.03.a", "s.starter.03.b", "s.starter.03.practice", "s.n5.w.001", "s.n5.w.005",
  ];
  assert.ok(catalog.materials.some(({ review }) => review.status === "draft"), "离线目录仍可读草稿");
  for (const scope of ["trial", "published"] as const) {
    const available = studyContentForScope(catalog, scope);
    assert.deepEqual(new Set(available.materials.map(({ id }) => id)), new Set(approved));
    assert.ok(available.materials.every(({ review }) => review.status === "approved" && review.reviewers.length > 0));
    assert.equal(available.starterLessons.length, scope === "trial" ? 3 : 0);
    assert.equal(available.kanaParticleNotes.length, scope === "trial" ? 2 : 0);
  }

  const pending = structuredClone(catalog);
  pending.materials.find(({ id }) => id === "s.starter.02.a")!.review.status = "draft";
  pending.materials.find(({ id }) => id === "s.n5.w.005")!.review.status = "draft";
  const gated = studyContentForScope(pending, "trial");
  assert.deepEqual(gated.starterLessons.map(({ id }) => id), ["starter.01"]);
  assert.deepEqual(gated.kanaParticleNotes.map(({ kanaId }) => kanaId), ["k.は"]);

  const withoutAudio = structuredClone(catalog);
  delete withoutAudio.materials.find(({ id }) => id === "s.starter.02.a")!.audio;
  const textAvailable = studyContentForScope(withoutAudio, "trial");
  assert.ok(textAvailable.materials.some(({ id }) => id === "s.starter.02.a"));
  assert.deepEqual(textAvailable.starterLessons.map(({ id }) => id), ["starter.01"]);
});

test("试用要求登录才能播放受保护录音，草稿音频即使有文件也不可播放", async () => {
  await inScope("trial", async () => {
    for (const [file, expected] of [
      ["s.n5.w.049.mp3", 401], ["w-28ddfdc9290cd67d.mp3", 401], ["s.n5.w.002.mp3", 404],
    ] as const) {
      assert.ok(existsSync(new URL(`../content/audio/n5/${file}`, import.meta.url)));
      const context = { params: Promise.resolve({ category: "n5", file }) };
      const response = await HEAD(new Request(`http://localhost/audio/n5/${file}`, { method: "HEAD" }), context);
      assert.equal(response.status, expected, file);
    }
  });
});
