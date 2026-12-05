import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadContent } from "../src/content/load.ts";
import { openDatabase } from "../src/server/database.ts";
import { KanaAudio } from "../src/server/kana-audio.ts";
import { appendLearnerAttempt } from "../src/server/learner-events.ts";
import { prepareAudioRollback } from "../src/server/prepare-audio-rollback.ts";

const catalog = loadContent();
const kanaRef = { kind: "kana", itemId: "k.え" } as const;
const contrastRef = { kind: "contrast", pairId: "kd.vowel_length.04", optionKana: "そこ" } as const;

test("音频引用跟随目录改名及辨音选项重排，旧题仍遵守发布范围", () => {
  const pair = catalog.kanaDiscrimination.find(({ id }) => id === contrastRef.pairId);
  assert.ok(pair);
  const audio = new KanaAudio({
    knowledgePoints: catalog.knowledgePoints.map((item) => item.type === "kana" && item.id === kanaRef.itemId
      ? { ...item, audio: "audio/kana/alternate-approved-e.mp3" } : item),
    kanaDiscrimination: [{ ...pair, options: [pair.options[1], pair.options[0]] }],
  });
  assert.equal(audio.file({ kind: "listen", audioRef: kanaRef }, true), "audio/kana/alternate-approved-e.mp3");
  assert.equal(audio.file({ kind: "listen", audioRef: kanaRef }, false), null);
  assert.equal(audio.file({ kind: "contrast", audioRef: contrastRef }, true), "audio/kana/cosyvoice-kd.vowel_length.04.1.mp3");
  assert.equal(audio.file({ kind: "contrast", audioRef: contrastRef }, false), "audio/kana/kd.vowel_length.04.1.mp3");

  const legacyContrast = { kind: "contrast", asset: "audio/kana/kd.vowel_length.04.1.mp3" };
  assert.equal(audio.file(legacyContrast, true), "audio/kana/cosyvoice-kd.vowel_length.04.1.mp3");
  const legacyOnly = { kind: "contrast", asset: "audio/kana/legacy-only.mp3" };
  assert.equal(audio.file(legacyOnly, true), legacyOnly.asset);
  assert.equal(audio.file(legacyOnly, false), null);
  assert.equal(audio.file({ kind: "contrast", asset: "audio/kana/../n5/other.mp3" }, true), null);
});

test("回退命令补全旧镜像兼容路径，保留课次、事件和快照里的稳定引用", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "curve-audio-rollback-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, "curve.sqlite");
  const database = openDatabase(path);
  const steps = [
    { id: "q1", kind: "learn", item: kanaRef.itemId, kana: "え", audioRef: kanaRef },
    { id: "q2", kind: "contrast", kana: contrastRef.optionKana, options: ["そこ", "そうこ"], audioRef: contrastRef },
    { id: "q3", kind: "word", kana: "あう" },
  ];
  const unchanged = '[{"id":"old","kind":"learn","kana":"え","asset":"audio/kana/u3048.mp3"}]';
  try {
    const insert = database.prepare(`
      INSERT INTO learning_sessions (id, user_id, day, mode, steps_json, cursor, step_count)
      VALUES (?, 'learner', '2026-12-01', 'daily', ?, ?, ?)
    `);
    insert.run("new", JSON.stringify(steps), 1, steps.length);
    insert.run("legacy", unchanged, 1, 1);
    appendLearnerAttempt(database, {
      userId: "learner", source: "kana", attemptId: "earlier-answer", occurredAt: "2026-12-01T00:00:00Z",
      correct: true, responseMs: 123, kana: { sessionId: "new", questionKind: "listen" },
    });

    const readSessions = () => database.prepare(`
      SELECT id, user_id, day, mode, cursor, step_count, exit_passed FROM learning_sessions ORDER BY rowid
    `).all();
    const readEvents = () => database.prepare("SELECT * FROM learner_event_log_v2 ORDER BY seq").all();
    const snapshots = () => database.prepare("SELECT steps_json FROM learning_sessions ORDER BY rowid").all()
      .map(({ steps_json }) => String(steps_json));
    const sessions = readSessions();
    const events = readEvents();
    assert.equal(events.length, 1);

    const convert = () => {
      const run = spawnSync(process.execPath, ["src/server/prepare-audio-rollback.ts", path], { encoding: "utf8" });
      assert.equal(run.status, 0, run.stderr);
      return JSON.parse(run.stdout);
    };
    assert.deepEqual(convert(), { sessionsUpdated: 1, stepsUpdated: 2 });
    assert.deepEqual(readSessions(), sessions);
    assert.deepEqual(readEvents(), events);
    const converted = snapshots();
    assert.equal(converted[1], unchanged);
    assert.deepEqual(JSON.parse(converted[0]), [
      { ...steps[0], asset: "audio/kana/u3048.mp3", trialAsset: "audio/kana/cosyvoice-u3048.mp3" },
      { ...steps[1], asset: "audio/kana/kd.vowel_length.04.1.mp3", trialAsset: "audio/kana/cosyvoice-kd.vowel_length.04.1.mp3" },
      steps[2],
    ]);
    const current = new KanaAudio(catalog);
    for (const step of JSON.parse(converted[0]).slice(0, 2)) {
      const approved = current.file(step, true);
      assert.ok(approved);
      assert.deepEqual(readFileSync(`content/${step.asset}`), readFileSync(`content/${approved}`));
      assert.deepEqual(readFileSync(`content/${step.trialAsset}`), readFileSync(`content/${approved}`));
    }
    assert.deepEqual(convert(), { sessionsUpdated: 0, stepsUpdated: 0 });
    assert.deepEqual(snapshots(), converted);
  } finally {
    database.close();
  }
});

test("发现缺失的音频引用时，整批回退转换回滚", (context) => {
  const database = openDatabase(":memory:");
  context.after(() => database.close());
  const insert = database.prepare(`
    INSERT INTO learning_sessions (id, user_id, day, mode, steps_json, step_count)
    VALUES (?, 'learner', '2026-12-01', 'daily', ?, 1)
  `);
  const valid = JSON.stringify([{ id: "q1", kind: "learn", item: kanaRef.itemId, kana: "え", audioRef: kanaRef }]);
  insert.run("valid", valid);
  insert.run("unknown-pair", JSON.stringify([{ id: "q2", kind: "contrast", kana: "そこ",
    audioRef: { ...contrastRef, pairId: "kd.missing" } }]));

  assert.throws(() => prepareAudioRollback(database, catalog), /课次 unknown-pair 的第 1 步无法解析音频引用/);
  const session = database.prepare("SELECT steps_json FROM learning_sessions WHERE id = 'valid'").get();
  assert.equal(session?.steps_json, valid);
});
