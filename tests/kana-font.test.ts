import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const stylesheet = new URL("../src/app/kana-font.css", import.meta.url);
const generator = new URL("../tools/fonts/generate-kana-css.mjs", import.meta.url);

test("教科书字体只载入假名分片，覆盖课程中的平片假名和组合记号", () => {
  const css = readFileSync(stylesheet, "utf8");
  const ranges = [...css.matchAll(/unicode-range:\s*([^;]+);/gu)].flatMap(([, list]) => list.split(",").map((range) => {
    const [start, end = start] = range.trim().slice(2).split("-").map((hex) => Number.parseInt(hex, 16));
    return { start, end };
  }));
  const items = JSON.parse(readFileSync(new URL("../content/kana.json", import.meta.url), "utf8")) as { form: string }[];
  const required = new Set([...items.map(({ form }) => form).join(""), ..."きゃティーゝゞヽヾ\u3099\u309a"]);

  for (const character of required) {
    const codepoint = character.codePointAt(0)!;
    assert.ok(ranges.some(({ start, end }) => start <= codepoint && codepoint <= end), `缺少 ${character}`);
  }
  assert.ok(ranges.every(({ start, end }) => start >= 0x3040 && end <= 0x30ff));
  assert.doesNotMatch(css, /https?:\/\//u);
});

test("假名字体 CSS 与锁定的 Fontsource 分片可重复生成", () => {
  execFileSync(process.execPath, [fileURLToPath(generator), "--check"], { stdio: "pipe" });
});
