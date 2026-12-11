import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { GET as GETAudio, HEAD as HEADAudio } from "../src/app/api/n4-study/audio/[asset]/route.ts";
import { POST as reportContentIssue } from "../src/app/api/v1/content-issues/route.ts";
import { GET, POST } from "../src/app/api/v1/n4-study/route.ts";
import { GET as GETN5, POST as POSTN5 } from "../src/app/api/v1/n5-study/route.ts";
import { POST as POSTProfile } from "../src/app/api/v1/profile/route.ts";
import { GET as GETProgress } from "../src/app/api/v1/progress/route.ts";
import { GET as GETToday } from "../src/app/api/v1/study/route.ts";
import { GET as GETCourseAudio } from "../src/app/audio/[category]/[file]/route.ts";
import { loadContent, type ContentCatalog } from "../src/content/load.ts";
import { writeN5AudioPackage } from "../src/content/n5-audio-package.ts";
import { buildN5FixedListeningSupplement } from "../src/content/n5-fixed-listening-supplement.ts";
import { loadN5StudyCurriculum } from "../src/content/n5-study-curriculum.ts";
import { writeN5TeachingSnapshot } from "../src/content/n5-teaching-db.ts";
import { verifyN4CourseAudio } from "../src/content/n4-course.ts";
import { importReviewedContentBatch } from "../src/content/reviewed-content-db.ts";
import type { MasteryDimension, StarterLesson } from "../src/domain/content.ts";
import type { N4Course } from "../src/domain/n4-study.ts";
import type { N4StudyState } from "../src/domain/n4-study-session.ts";
import type { N5StudyState } from "../src/domain/n5-study.ts";
import { Accounts } from "../src/server/accounts.ts";
import { getDatabase } from "../src/server/database.ts";
import { appendLearnerMilestone, appendN5StudyAttempt, readLearnerEvents } from "../src/server/learner-events.ts";
import { N4StudyService } from "../src/server/n4-study.ts";

const digest = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");

function writeN5Fixture(root: string) {
  const sample = loadContent();
  const word = sample.knowledgePoints.find((item) => item.type === "word" && item.id === "w.ある.1");
  assert.ok(word?.type === "word");
  const grammarIds = ["g.は.主題", "g.です.名詞", "g.が.主語", "g.ます.1", "g.を.対象"];
  const grammar = sample.knowledgePoints.filter(({ id }) => grammarIds.includes(id));
  const explanation = { id: "fixture", body: "测试用讲解", examples: [], contrasts: [] };
  const words = Array.from({ length: 149 }, (_, index) =>
    ({ ...word, id: "fixture.word." + index, form: "例" + index, explanation_id: explanation.id }));
  const kataWord = { ...word, id: "fixture.kata", form: "ケーキ", reading: "けーき", explanation_id: explanation.id };
  const items = [{ ...word, explanation_id: explanation.id }, ...words,
    ...grammar.map((item) => ({ ...item, explanation_id: explanation.id }))]
    .map((item) => ({ ...item, relations: { prereq: [], confusable: [] } }));
  const sentence = { text: "本があります。", reading: "ほんがあります。", zh: "这里有书。" };
  const bytes = "test recording";
  const starterAudio = `audio/n5review/${digest(bytes)}.mp3`;
  const materials = ["dialogue-a", "dialogue-b", "practice"].map((id) => ({
    ...sentence, id, kind: "sentence" as const, domain: "fixture", source: "curated" as const,
    items: items.map(({ id }) => id), review: { status: "approved" as const, reviewers: ["fixture"] },
    audio: starterAudio,
  }));
  const starterLessons: StarterLesson[] = Array.from({ length: 26 }, (_, index) => ({
    id: "starter." + String(index + 1).padStart(2, "0"), title: "测试起步课",
    targets: materials[0].items, dialogue: ["dialogue-a", "dialogue-b"], dictation: "dialogue-a",
    substitution: "practice", ...(index === 25 && { optional: true }),
  }));
  const catalog: ContentCatalog = {
    knowledgePoints: [...items, { ...kataWord, relations: { prereq: [], confusable: [] } }], materials, starterLessons,
    explanations: [explanation], starterConcepts: [], starterTextReadings: [],
    vocabularyAudio: [{ form: word.form, reading: word.reading, audio: starterAudio, items: [word.id] }], vocabularySkeleton: [],
    grammarSkeleton: [], kanaDiscrimination: [], kanaParticleNotes: [], kanaConcepts: [],
    n5Reference: { concepts: [], materials: [], quantities: [], starter: [] },
  };

  const audioRoot = join(root, "n5-recordings");
  mkdirSync(audioRoot);
  const relativePath = "fixture.mp3";
  writeFileSync(join(audioRoot, relativePath), bytes);
  const passage = { ...sentence, id: "s.n5.full.m.001", title: "测试听读", kind: "passage", focus: [],
    checks: [{ prompt: "这里有什么？", accepted: ["书"] }], production: { prompt: "写出中译", accepted: [sentence.zh] } };
  const directory = join(root, "n5-content");
  const manifest = writeN5AudioPackage({ directory, audioRoot,
    rows: [{ kind: "material", id: passage.id, source: "fixture", reviewVersion: "1".repeat(16), note: "fixture",
      content: passage, audio: [passage] }],
    recordings: [{ id: passage.id, number: "001", source: passage.text, reading: passage.reading, relativePath,
      sha256: digest(bytes), voice: "fixture", note: "" }] });
  const databasePath = join(directory, manifest.database.file);
  const database = new DatabaseSync(databasePath);
  try {
    const { version } = database.prepare("SELECT version FROM reviewed_content_records WHERE kind = 'material'").get()!;
    const supplemental = buildN5FixedListeningSupplement(catalog, manifest.textBatch.version,
      new Map([[passage.id, { version: String(version) }]]), { words: [], grammar: [], wordUpdates: [], grammarUpdates: [] },
      [{ id: passage.id, words: [word.id], grammar: [], pendingMappings: [] }]);
    importReviewedContentBatch(database, supplemental.batch);
    writeN5TeachingSnapshot(database, { text: manifest.textBatch.version, audio: manifest.audioBatch.version }, catalog);
  } finally {
    database.close();
  }
  writeFileSync(join(directory, "manifest.json"), JSON.stringify({ ...manifest,
    database: { ...manifest.database, sha256: digest(readFileSync(databasePath)) } }));
  return { directory, starterLessons, starterAudio, course: loadN5StudyCurriculum(catalog, directory) };
}

test("N4 接口隔离试用范围、账号与后续课程，并支持播放当前录音的分段加载", async (context) => {
  const directory = mkdtempSync(join(tmpdir(), "curve-n4-api-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  process.env.CURVE_DB_PATH = ":memory:";
  process.env.CURVE_CONTENT_SCOPE = "published";
  process.env.CURVE_N4_CONTENT_DIR = directory;
  const n5 = writeN5Fixture(directory);
  const sha = "a".repeat(64);
  const audio = "n4.word.v001";
  mkdirSync(join(directory, "audio"));
  writeFileSync(join(directory, "audio", `${sha}.mp3`), "beforeafter");
  const card = { id: "card", kind: "vocabulary" as const, title: "語", explanation: "词语", audio,
    examples: [{ text: "日本語", reading: "にほんご", meaning: "日语", audio }] };
  const question = { id: "question", cardId: "card", kind: "reading" as const, prompt: "写出词的读法。", accepted: ["ご"],
    feedback: "音读是「ご」。", item: "w.語.1", dimension: "读音" as const, audio };
  const lessons = ["one", "two"].map((id) => ({ id, title: id, cards: [card], questions: [question] }));
  const oldCourse: N4Course = { version: "fixture", modules: [{ id: "module", title: "模块", lessons }] };
  const audioPackage = { format: 1 as const, root: directory, course: oldCourse, audio: { [audio]: sha } };
  assert.throws(() => verifyN4CourseAudio({ ...audioPackage, audio: {} }), /缺少指纹/u);
  assert.throws(() => verifyN4CourseAudio({ ...audioPackage, audio: { [audio]: "b".repeat(64) } }), /缺少录音/u);
  assert.throws(() => verifyN4CourseAudio(audioPackage), /SHA-256/u);
  const verifiedSha = digest("beforeafter");
  writeFileSync(join(directory, "audio", `${verifiedSha}.mp3`), "beforeafter");
  verifyN4CourseAudio({ ...audioPackage, audio: { [audio]: verifiedSha } });
  const writeCourse = (version: string, hash: string) => {
    writeFileSync(join(directory, "course-next.json"), JSON.stringify({ format: 1, audio: { [audio]: hash },
      course: { ...oldCourse, version } }));
    renameSync(join(directory, "course-next.json"), join(directory, "course.json"));
  };
  writeCourse("fixture", sha);

  const learners = getDatabase();
  const accounts = new Accounts(learners);
  const { userId, token } = accounts.register({ username: "n4-test", password: "n4-test-password", inviteCode: accounts.createInvite() });
  const other = accounts.register({ username: "n4-other", password: "n4-other-password", inviteCode: accounts.createInvite() });
  const early = accounts.register({ username: "n4-early", password: "n4-early-password", inviteCode: accounts.createInvite() });
  const profile = { goals: ["jlpt"], domains: [], minutes: 10 };
  const cookie = (value: string) => ({ cookie: `curve_session=${value}` });
  const endpoint = "http://curve.test/api/v1/n4-study";
  const post = (body: object, origin = "http://curve.test", learnerToken = token) => POST(new Request(endpoint, { method: "POST",
    headers: { ...cookie(learnerToken), origin, "content-type": "application/json" }, body: JSON.stringify(body),
  }));
  const get = (learnerToken = token) => GET(new Request(endpoint, { headers: cookie(learnerToken) }));
  const today = async (learnerToken: string) => {
    const response = await GETToday(new Request("http://curve.test/api/v1/study", { headers: cookie(learnerToken) }));
    assert.equal(response.status, 200);
    return response.json() as Promise<{ n4StudyEnabled: boolean; n5StudyEnabled: boolean }>;
  };
  const occurredAt = new Date(Date.now() - 1000).toISOString();
  const passKana = (learner: string, script: "hiragana" | "katakana") => {
    const targetId = randomUUID();
    learners.prepare("INSERT INTO learning_sessions (id, user_id, day, mode, steps_json, step_count, kana_script) VALUES (?, ?, ?, 'exit', '[]', 0, ?)")
      .run(targetId, learner, occurredAt.slice(0, 10), script);
    appendLearnerMilestone(learners, { userId: learner, kind: "exit_passed", targetId, occurredAt });
  };
  const passCore = (learner: string) => {
    for (const { id, optional } of n5.starterLessons) {
      if (!optional) appendLearnerMilestone(learners, { userId: learner, kind: "starter_completed", targetId: id, occurredAt });
    }
  };
  const requirements = n5.course.units.flatMap(({ id, questions }) =>
    [...new Set(questions.map(({ dimension }) => dimension))].map((dimension) => ({ id, dimension })));
  const pass = (learner: string, { id, dimension }: { id: string; dimension: MasteryDimension }) => {
    appendN5StudyAttempt(learners, { userId: learner, attemptId: randomUUID(), day: occurredAt.slice(0, 10), sessionId: "n5-fixture",
      reviewDue: false, evidence: { user: learner, ts: occurredAt, item: id, dim: dimension, outcome: "pass", evidence: "strong",
        modality: "typed" }, submission: { kind: "typed", value: "fixture" } });
  };

  assert.equal((await GET(new Request(endpoint))).status, 401);
  assert.equal((await get()).status, 409);
  accounts.saveProfile(userId, profile);
  accounts.saveProfile(other.userId, profile);
  accounts.saveProfile(early.userId, profile);
  const locked = await get();
  assert.equal(locked.headers.get("cache-control"), "no-store");
  assert.equal((await locked.json() as N4StudyState).phase, "locked");
  assert.equal((await post({ action: "start", lessonId: "one" })).status, 404);
  process.env.CURVE_CONTENT_SCOPE = "trial";
  process.env.CURVE_REGULAR_MATERIAL = "1";
  process.env.CURVE_N5_CONTENT_DIR = n5.directory;

  const selected = new Map((["N5", "N4", "N3", "N2", "N1"] as const).map((startingLevel) => {
    const learner = accounts.register({ username: `chosen-${startingLevel}`, password: "choose-password", inviteCode: accounts.createInvite() });
    accounts.saveProfile(learner.userId, { ...profile, startingLevel });
    return [startingLevel, learner] as const;
  }));
  for (const [level, learner] of selected) {
    const dashboard = await today(learner.token);
    assert.equal(dashboard.n5StudyEnabled, level === "N5", level + " 的默认 N5 资格");
    assert.equal(dashboard.n4StudyEnabled, level === "N4", level + " 的默认 N4 资格");
    assert.equal((await (await get(learner.token)).json()).phase, level === "N4" ? "ready" : "locked");
    assert.deepEqual(readLearnerEvents(learners, learner.userId), [], "选择起点不伪造学习表现");
  }
  const n5Starter = selected.get("N5")!;
  const n4Starter = selected.get("N4")!;
  accounts.saveProfile(n4Starter.userId, { ...profile, supplementalLevels: ["N5"] });
  assert.equal((await today(n4Starter.token)).n5StudyEnabled, true);
  const progress = await GETProgress(new Request("http://curve.test/api/v1/progress", { headers: cookie(n4Starter.token) }));
  assert.equal(progress.status, 200);
  const formalProgress = await progress.json();
  assert.equal(formalProgress.phases.kana.exitPassed, false);
  assert.equal(formalProgress.phases.starter, null);
  assert.equal(formalProgress.n5.groups.find(({ id }: { id: string }) => id === "words").unlearned, 151);
  const audioFile = n5.starterAudio.split("/").at(-1)!;
  const n5Audio = (learnerToken: string) => GETCourseAudio(new Request("http://curve.test/" + n5.starterAudio, { headers: cookie(learnerToken) }),
    { params: Promise.resolve({ category: "n5review", file: audioFile }) });
  assert.equal((await n5Audio(n4Starter.token)).status, 404, "确认起点后仍只能取已开放的课程录音");
  const n5Opening = await POSTN5(new Request("http://curve.test/api/v1/n5-study", { method: "POST", body: JSON.stringify({ action: "start" }),
    headers: { ...cookie(n4Starter.token), "content-type": "application/json" } }));
  assert.equal(n5Opening.status, 200);
  const n5Session = (await n5Opening.json() as N5StudyState).session!;
  assert.equal(n5Session.step.audio, n5.starterAudio);
  const n5Issue = { scope: "N5", sessionId: n5Session.id, stepId: n5Session.step.id, kind: "audio" };
  const reportN5 = (token: string) => reportContentIssue(new Request("http://curve.test/api/v1/content-issues", {
    method: "POST", headers: { ...cookie(token), "content-type": "application/json" }, body: JSON.stringify(n5Issue),
  }));
  assert.equal((await reportN5(n4Starter.token)).status, 201);
  assert.equal((await reportN5(n5Starter.token)).status, 409);
  const n5Report = learners.prepare(`
    SELECT level, content_version, lesson_id, card_id, question_id FROM formal_content_issue_reports WHERE user_id = ?
  `).get(n4Starter.userId);
  assert.equal(n5Report?.level, "N5");
  assert.match(String(n5Report?.content_version), /^[a-f0-9]{64}$/u);
  assert.equal(n5Report?.lesson_id, "n5-daily");
  assert.ok(n5.course.units.some(({ id }) => id === n5Report.card_id));
  assert.equal(n5Report.question_id, null);
  assert.equal(await (await n5Audio(n4Starter.token)).text(), "test recording");
  assert.equal((await n5Audio(n5Starter.token)).status, 404, "另一名学员未打开同一课程录音");
  accounts.saveProfile(n4Starter.userId, { ...profile, minutes: 20 });
  const n4Opening = await post({ action: "start", lessonId: "one" }, undefined, n4Starter.token);
  assert.equal(n4Opening.status, 200, "自选 N4 后可以边保留 N5 断点边开启 N4");
  const n4Session = (await n4Opening.json() as N4StudyState).session!;
  assert.equal(n4Session.lessonId, "one");
  const history = readLearnerEvents(learners, n4Starter.userId);
  const adjusted = await POSTProfile(new Request("http://curve.test/api/v1/profile", {
    method: "POST", headers: { ...cookie(n4Starter.token), "content-type": "application/json" },
    body: JSON.stringify({ ...profile, changeStartingLevel: "beginner" }),
  }));
  assert.equal(adjusted.status, 200);
  assert.equal((await today(n4Starter.token)).n5StudyEnabled, true, "调整到假名后仍可从今日续做 N5");
  assert.equal((await today(n4Starter.token)).n4StudyEnabled, true, "调整到假名后仍可从今日续做 N4");
  assert.deepEqual((await (await get(n4Starter.token)).json()).session, n4Session);
  const n5Resumed = await GETN5(new Request("http://curve.test/api/v1/n5-study", { headers: cookie(n4Starter.token) }));
  assert.deepEqual((await n5Resumed.json()).session, n5Session);
  assert.deepEqual(readLearnerEvents(learners, n4Starter.userId), history, "调整或读取起点不改动既往事件");
  assert.equal((await post({ action: "start", lessonId: "one" }, undefined, n5Starter.token)).status, 409);
  for (const requirement of requirements) pass(n5Starter.userId, requirement);
  assert.equal((await today(n5Starter.token)).n4StudyEnabled, true, "自选 N5 后学完正式日课也可以升到 N4");

  const existing = new N4StudyService(learners, oldCourse, { audioVersions: { [audio]: sha } }).start(early.userId, "one").session!;
  assert.equal(existing.step.kind, "card");
  const existingAudio = new URL(existing.step.card.audio!, endpoint);
  const existingAudioParams = { params: Promise.resolve({ asset: existingAudio.pathname.split("/").at(-1)! }) };
  assert.deepEqual(await (await get(early.token)).json(), { phase: "locked", modules: [], due: 0 });
  assert.equal((await post({ action: "start", lessonId: "one" }, undefined, early.token)).status, 409);
  assert.equal((await GETAudio(new Request(existingAudio, { headers: cookie(early.token) }), existingAudioParams)).status, 404);
  passKana(early.userId, "hiragana");
  assert.equal((await (await get(early.token)).json()).phase, "locked");
  passCore(early.userId);
  passKana(early.userId, "katakana");
  for (const requirement of requirements.slice(0, -1)) pass(early.userId, requirement);
  assert.equal((await (await get(early.token)).json()).phase, "locked");
  assert.equal((await today(early.token)).n4StudyEnabled, false);
  pass(early.userId, requirements.at(-1)!);
  const reopened = await (await get(early.token)).json() as N4StudyState;
  assert.equal(reopened.session?.id, existing.id);
  assert.equal(reopened.session?.step.id, existing.step.id);
  const graduated = await today(early.token);
  assert.equal(graduated.n4StudyEnabled, true);
  assert.equal(graduated.n5StudyEnabled, true);
  assert.equal((await GETAudio(new Request(existingAudio, { headers: cookie(early.token) }), existingAudioParams)).status, 200);

  passKana(userId, "hiragana");
  passCore(userId);
  passKana(userId, "katakana");
  for (const requirement of requirements) pass(userId, requirement);
  assert.equal((await post({ action: "start", lessonId: "two" })).status, 409);
  assert.equal((await post({ action: "start", lessonId: "one" }, "https://other.test")).status, 403);
  const started = await post({ action: "start", lessonId: "one" });
  assert.equal(started.status, 200);
  const session = (await started.json() as N4StudyState).session!;
  assert.equal(session.step.kind, "card");
  const url = new URL(session.step.card.audio!, endpoint);
  const audioParams = { params: Promise.resolve({ asset: url.pathname.split("/").at(-1)! }) };
  assert.equal((await GETAudio(new Request(url), audioParams)).status, 401);
  assert.equal((await GETAudio(new Request(url, { headers: cookie(other.token) }), audioParams)).status, 404);
  const response = await GETAudio(new Request(url, { headers: { ...cookie(token), range: "bytes=0-5" } }), audioParams);
  assert.equal(response.status, 206);
  assert.equal(response.headers.get("content-range"), "bytes 0-5/11");
  assert.equal(await response.text(), "before");
  const head = await HEADAudio(new Request(url, { method: "HEAD", headers: cookie(token) }), audioParams);
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("content-length"), "11");
  assert.equal(await head.text(), "");

  const updatedSha = "b".repeat(64);
  writeFileSync(join(directory, "audio", `${updatedSha}.mp3`), "changed");
  writeCourse("updated", updatedSha);
  const resumed = await GETAudio(new Request(url, { headers: cookie(token) }), audioParams);
  assert.equal(await resumed.text(), "beforeafter", "更新挂载包后，正在学的步骤继续使用原版录音。");

  const stepResponse = await post({ action: "next", sessionId: session.id, stepId: session.step.id });
  const step = (await stepResponse.json() as N4StudyState).session!.step;
  assert.equal(step.kind, "question");
  assert.equal((await GETAudio(new Request(url, { headers: cookie(token) }), audioParams)).status, 404);
  const answer = { action: "answer", sessionId: session.id, stepId: step.id, answer: "go", elapsedMs: 300 };
  assert.equal((await post({ ...answer, attemptId: "invalid" })).status, 400);
  const graded = await post({ ...answer, attemptId: randomUUID() });
  const answered = (await graded.json() as N4StudyState).session!.step;
  assert.equal(answered.kind, "question");
  assert.equal(answered.feedback?.correct, true);
  const attempt = readLearnerEvents(learners, userId).find(({ kind, source }) => kind === "attempt" && source === "n4-study");
  assert.ok(attempt?.kind === "attempt");
  assert.equal(attempt.contentVersion, "fixture");
  assert.deepEqual(attempt.audioVersions, [sha]);
  const completed = await post({ action: "next", sessionId: session.id, stepId: step.id });
  assert.equal((await completed.json() as N4StudyState).modules[0]?.lessons[1]?.status, "ready");
});
