import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { readFixedListeningPilot } from "../src/content/fixed-listening.ts";
import { checkReviewedLegacyAudioBindings } from "../src/content/n5-reviewed-examples.ts";
import type { Material } from "../src/domain/content.ts";

function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

test("旧例句和固定听力的审定指纹随挂载录音发布", () => {
  const project = process.cwd();
  const release = mkdtempSync(join(tmpdir(), "curve-legacy-audio-"));
  const example: Material = {
    id: "s.n5.w.002", text: "あなたは学生ですか。", reading: "あなたはがくせいですか。", zh: "你是学生吗？",
    audio: "audio/n5/s.n5.w.002.mp3", kind: "sentence", domain: "日常", items: ["w.学生.1"], source: "curated",
    review: { status: "approved", reviewers: ["fixture"] },
  };
  const audio = "replacement recording fixture";
  const pilot = { id: "s.n5.full.m.007", title: "家族", text: "家族です。", reading: "かぞくです。", zh: "是家人。" };
  const fixedAudio = `audio/n5-fixed-listening/review-859-${sha256(audio).slice(0, 10)}.mp3`;

  function writeContent(path: string, data: string) {
    const dest = join(release, "content", path);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, data);
  }

  writeContent(example.audio!, audio);
  writeContent(fixedAudio, audio);
  writeContent("audio/n5-legacy-reviewed-audio.json", JSON.stringify({ recordings: [{ ...example, sha256: sha256(audio) }] }));
  writeContent("audio/n5-fixed-listening.json", JSON.stringify([{ ...pilot, audio: fixedAudio,
    prerequisites: [{ type: "word", itemId: "w.家族.1" }], pendingMappings: [],
    review: { status: "approved", number: "859", audioSha256: sha256(audio), textVersion: "a07f9fd20deeeec7",
      textSha256: sha256(JSON.stringify([pilot.id, pilot.title, pilot.text, pilot.reading, pilot.zh])) },
  }]));

  try {
    process.chdir(release);
    checkReviewedLegacyAudioBindings([example]);
    assert.equal(readFixedListeningPilot()[0].audio, fixedAudio);

    writeContent(example.audio!, "unreviewed bytes");
    writeContent(fixedAudio, "unreviewed bytes");
    assert.throws(() => checkReviewedLegacyAudioBindings([example]), /录音指纹不符/u);
    assert.throws(() => readFixedListeningPilot(), /试听记录不匹配/u);
  } finally {
    process.chdir(project);
    rmSync(release, { recursive: true, force: true });
  }
});
