import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { loadContent } from "./load.ts";
import { legacyKanaAudioPath } from "./release-scope.ts";

const dictionary = "/var/lib/mecab/dic/open-jtalk/naist-jdic";
const voice = "/usr/share/hts-voice/nitech-jp-atr503-m001/nitech_jp_atr503_m001.htsvoice";
const referenceOutput = new URL("../../.local/open-jtalk-kana/", import.meta.url);
const catalog = loadContent();
const hiragana = catalog.knowledgePoints.filter((item) => item.type === "kana")
  .filter(({ form }) => /^[ぁ-ゖ]$/u.test(form));
const readings = new Map(hiragana.map(({ form, reading }) => [form, reading]));

function expectedPhones(kana: string): string[] {
  const phones: string[] = [];
  for (const char of kana) {
    if (char === "っ") {
      phones.push("cl");
    } else if (char === "う" && phones.at(-1) === "o") {
      phones.push("o");
    } else {
      const reading = readings.get(char);
      assert.ok(reading, `缺少假名读音 ${char}`);
      if (reading === "n") {
        phones.push("N");
      } else {
        phones.push(...(reading.match(/[^aeiou]+|[aeiou]/g) ?? []));
      }
    }
  }
  return phones;
}

const stage = mkdtempSync(join(tmpdir(), "curve-kana-audio-"));
const generated = new Map<string, string[]>();

function synthesize(text: string, kana: string, selectedAudio: string | undefined) {
  const audio = selectedAudio && legacyKanaAudioPath(selectedAudio);
  assert.ok(audio && /^audio\/kana\/[a-z0-9._-]+\.mp3$/.test(audio), `缺少音频文件名 ${kana}`);
  const expected = expectedPhones(kana);
  const prior = generated.get(audio);
  if (prior) {
    assert.deepEqual(prior, expected, `同一音频引用匹配了不同读音 ${audio}`);
    return;
  }

  const input = join(stage, "input.txt");
  const wave = join(stage, "raw.wav");
  const trace = join(stage, "trace.txt");
  writeFileSync(input, `${text}\n`, "utf8");
  execFileSync("open_jtalk", ["-x", dictionary, "-m", voice, "-ow", wave, "-ot", trace, input]);

  const labels = readFileSync(trace, "utf8");
  const phones = Array.from(labels.matchAll(/^\s*\d+\s+\d+\s+\S+?-(\w+)\+/gm), ([, phone]) => phone)
    .filter((phone) => phone !== "sil" && phone !== "pau")
    .map((phone) => /^[AIUEO]$/.test(phone) ? phone.toLowerCase() : phone);
  assert.deepEqual(phones, expected, `合成音素与目标假名不符 ${text} (${kana})`);

  execFileSync("lame", ["--silent", "-m", "m", "-b", "64", wave, join(stage, basename(audio))]);
  generated.set(audio, phones);
}

try {
  for (const { form } of hiragana) {
    const katakana = String.fromCharCode(form.charCodeAt(0) + 0x60);
    const legacyPath = `audio/kana/u${form.charCodeAt(0).toString(16)}.mp3`;
    synthesize(katakana, form, legacyPath);
  }
  for (const { options } of catalog.kanaDiscrimination) {
    for (const { text, kana, audio } of options) {
      synthesize(text, kana, audio);
    }
  }

  mkdirSync(referenceOutput, { recursive: true });
  for (const audio of generated.keys()) {
    const file = basename(audio);
    copyFileSync(join(stage, file), new URL(file, referenceOutput));
  }
  console.log(`已在 ${referenceOutput.pathname} 生成 ${generated.size} 份对照音频，音素与假名一致`);
} finally {
  rmSync(stage, { force: true, recursive: true });
}
