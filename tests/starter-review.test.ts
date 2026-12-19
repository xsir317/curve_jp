import assert from "node:assert/strict";
import { test } from "node:test";
import { loadContent } from "../src/content/load.ts";
import type { MasteryDimension } from "../src/domain/content.ts";
import { openDatabase } from "../src/server/database.ts";
import { appendLearnerAttempt, appendLearnerMilestone, readLearnerEvents } from "../src/server/learner-events.ts";
import { StarterReview, StarterReviewError } from "../src/server/starter-review.ts";

const fullCatalog = loadContent();
const catalog = { ...fullCatalog, starterLessons: fullCatalog.starterLessons.map((lesson) => ({ ...lesson, grammarReview: undefined })) };
const user = "learner";
const completed = "starter.01";
const time = new Date("2026-12-01T01:20:00.000Z");
const firstWords = ["w.それ.1", "w.これ.1", "w.水.1", "w.お茶.1"];

function complete(database: ReturnType<typeof openDatabase>, userId = user, targetId = completed) {
  appendLearnerMilestone(database, { userId, kind: "starter_completed", targetId, occurredAt: time.toISOString() });
}

function priorAttempt(database: ReturnType<typeof openDatabase>, item: string, dim: MasteryDimension, stamp: Date) {
  const ts = stamp.toISOString();
  appendLearnerAttempt(database, {
    userId: user, source: "starter", attemptId: `prior:${item}:${dim}`, occurredAt: ts, correct: true, responseMs: null,
    evidence: { user, item, dim, ts, outcome: "pass", evidence: "strong", modality: "typed" },
  });
}

test("起步复习先回顾已学词，答题记弱证据并在次日保留独立抽查", (t) => {
  const database = openDatabase(":memory:");
  t.after(() => database.close());
  complete(database);
  let now = time;
  const service = () => new StarterReview(database, catalog, () => now);
  const preview = service().start(user, 1, undefined, true);
  assert.ok(preview.session?.preview);
  assert.equal(preview.session.preview.cards.length, 1);
  assert.deepEqual(service().view(user, 1), preview);
  const question = service().continuePreview(user, preview.session.preview.id).session?.question;
  assert.ok(question);
  assert.equal(service().view(user, 1).session?.preview, undefined);
  const { feedback } = service().answer(user, 1, question.id, "", null);
  assert.equal(feedback?.correct, false);
  const assisted = readLearnerEvents(database, user).at(-1);
  assert.ok(assisted?.kind === "attempt" && assisted.strength === "weak");
  now = new Date(time.getTime() + 86_400_000);
  const check = service().start(user, 1, undefined, true).session;
  assert.equal(check?.preview, undefined);
  assert.ok(check?.question);
  service().answer(user, 1, check.question.id, "", null);
  const independent = readLearnerEvents(database, user).at(-1);
  assert.ok(independent?.kind === "attempt" && independent.strength === "strong");
});

test("旧客户端续做已展示回顾信息的分组复习时仍记弱证据", (t) => {
  const database = openDatabase(":memory:");
  t.after(() => database.close());
  complete(database);
  const service = new StarterReview(database, catalog, () => time);
  const preview = service.start(user, 1, undefined, true).session;
  assert.ok(preview?.preview && preview.question);
  service.answer(user, 1, preview.question.id, "", null);
  const attempt = readLearnerEvents(database, user).at(-1);
  assert.ok(attempt?.kind === "attempt" && attempt.strength === "weak");
});

test("完成找书课后，ます形的接续与整句产出各自记录强证据", (t) => {
  const database = openDatabase(":memory:");
  t.after(() => database.close());
  const onlyMasu = { ...fullCatalog, starterLessons: fullCatalog.starterLessons.filter(({ id }) => id === "starter.02")
    .map((lesson) => ({ ...lesson, targets: ["g.ます.1"], grammarReview: lesson.grammarReview?.filter(({ item }) => item === "g.ます.1") })) };
  const service = new StarterReview(database, onlyMasu, () => time);
  complete(database, "another", "starter.02");
  assert.equal(service.start(user, 2).session, null);
  complete(database, user, "starter.02");

  const initial = service.start(user, 2);
  assert.equal(initial.session?.total, 1);
  const connection = initial.session?.question;
  assert.ok(connection?.kind === "grammar-connection");
  assert.equal(connection.prompt, "ある");
  assert.deepEqual(Object.keys(connection).sort(), ["hint", "id", "kind", "prompt"]);
  assert.deepEqual(new StarterReview(database, onlyMasu, () => time).start(user, 2), initial);
  const connected = service.answer(user, 2, connection.id, "arimasu", 1250);
  assert.equal(connected.feedback?.correct, true);
  assert.equal(connected.feedback?.text, "あります");
  assert.equal(connected.feedback?.kind, "grammar");
  assert.deepEqual(service.answer(user, 2, connection.id, "ある", 999), connected);

  const production = service.start(user, 2).session?.question;
  assert.ok(production?.kind === "grammar-production");
  assert.equal(production.prompt, "房间里有水。");
  assert.equal(service.answer(user, 2, production.id, "へやに水が有ります。", 2450).feedback?.correct, true);
  const attempts = readLearnerEvents(database, user).flatMap((event) => event.kind === "attempt" ? [event] : []);
  assert.deepEqual(attempts.map((event) => [
    event.evidence && "dim" in event.evidence ? event.evidence.dim : null, event.strength, event.reviewDue, event.responseMs,
  ]), [["接续", "strong", false, 1250], ["产出", "strong", false, 2450]]);

  const later = new StarterReview(database, onlyMasu, () => new Date("2026-12-20T01:20:00.000Z"));
  const due = later.start(user, 2).session;
  assert.equal(due?.total, 1);
  assert.equal(due?.question?.kind, "grammar-connection");
  assert.equal(later.answer(user, 2, due.question.id, "ある", 120).feedback?.correct, false);
  const last = readLearnerEvents(database, user).at(-1);
  assert.ok(last?.kind === "attempt" && last.reviewDue);
});

test("语法题接受罗马字和有效汉字写法，不能把助词的同音字算对", (t) => {
  for (const [item, lessonId, answer, correct] of [
    ["g.ます.1", "starter.02", "有ります", true],
    ["g.は.主題", "starter.01", "korehaochadesu", true],
    ["g.は.主題", "starter.01", "これわおちゃです", false],
    ["g.を.対象", "starter.03", "朝はお茶お飲みます", false],
  ] as const) {
    const database = openDatabase(":memory:");
    t.after(() => database.close());
    const selected = { ...fullCatalog, starterLessons: fullCatalog.starterLessons.filter(({ id }) => id === lessonId)
      .map((lesson) => ({ ...lesson, targets: [item] })) };
    const service = new StarterReview(database, selected, () => time);
    complete(database, user, lessonId);
    const question = service.start(user, 1).session?.question;
    assert.ok(question?.kind === (item === "g.ます.1" ? "grammar-connection" : "grammar-production"));
    assert.equal(service.answer(user, 1, question.id, answer, null).feedback?.correct, correct);
  }
});

test("仅复习本人已经完成的起步课词汇，旧完成事件不会凭空产生证据", (t) => {
  const database = openDatabase(":memory:");
  t.after(() => database.close());
  const service = new StarterReview(database, catalog, () => time);
  complete(database, "another", "starter.02");
  database.prepare("INSERT INTO starter_study_progress VALUES (?, 'starter.02', 'complete', 1)").run(user);
  assert.deepEqual(service.start(user, 5), { due: 0, nextDue: null, session: null });

  complete(database);
  assert.deepEqual(service.view(user, 0), { due: 4, nextDue: null, session: null });
  assert.equal(service.start(user, 0).session, null);
  const started = service.start(user, 1);
  assert.equal(started.session?.total, 2);
  const question = started.session?.question;
  assert.equal(question?.kind, "listen");
  assert.deepEqual(Object.keys(question).sort(), ["audio", "id", "kind", "options"]);
  assert.equal(question.audio, `/api/starter-review/audio/${question.id}`);
  assert.ok(question.options.length >= 2);
  assert.ok(question.options.every((option) => !/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(option.label)));
  assert.equal(new Set(question.options.map(({ id }) => id)).size, question.options.length);
  assert.match(service.audioFile(user, question.id) ?? "", /^audio\/n5\/[\w.-]+\.mp3$/);
  assert.equal(service.audioFile("another", question.id), null);
  assert.throws(() => service.answer("another", 1, question.id, question.options[0].id, 500), StarterReviewError);
  assert.deepEqual(new StarterReview(database, catalog, () => time).start(user, 10), started);
  assert.equal(readLearnerEvents(database, user).filter(({ kind }) => kind === "attempt").length, 0);
});

test("可从进度直接开始指定维度的复习，已开始的队列保留续做", (t) => {
  const database = openDatabase(":memory:");
  t.after(() => database.close());
  const service = new StarterReview(database, catalog, () => time);
  complete(database);
  const focused = service.start(user, 1, "读音");
  assert.equal(focused.session?.total, 2);
  assert.equal(focused.session?.question?.kind, "read");
  assert.deepEqual(service.start(user, 1, "产出"), focused);
});

test("到期优先，同批每个词只练一次，作答事件与断点及重试一致", (t) => {
  const database = openDatabase(":memory:");
  t.after(() => database.close());
  const service = new StarterReview(database, catalog, () => time);
  complete(database);
  const past = new Date("2026-11-30T00:00:00.000Z");
  priorAttempt(database, "w.水.1", "读音", past);
  priorAttempt(database, "w.水.1", "听辨", past);
  priorAttempt(database, "w.それ.1", "读音", past);
  priorAttempt(database, "w.図書館.1", "读音", past);
  let state = service.start(user, 10);
  const read = state.session?.question;
  assert.equal(read?.kind, "read");
  assert.equal(read.prompt, "水");
  assert.equal(state.session?.total, 4);
  const first = service.answer(user, 10, read.id, "水", 321);
  assert.equal(first.feedback?.correct, false);
  assert.equal(first.feedback?.text, "水");
  assert.ok(first.feedback?.nextDue && Date.parse(first.feedback.nextDue) > time.getTime());
  assert.deepEqual(service.answer(user, 10, read.id, "mizu", 964), first);
  state = first.state;
  const choices = new Map<string, string>();
  while (state.session?.question) {
    const listen = state.session.question;
    assert.equal(listen.kind, "listen");
    assert.ok(listen.options.some(({ label }) => label === "水"));
    assert.throws(() => service.answer(user, 10, listen.id, "arbitrary-option", 50), StarterReviewError);
    const answer = choices.size ? "" : listen.options[0].id;
    if (answer) choices.set(listen.id, answer);
    const result = service.answer(user, 10, listen.id, answer, 200);
    if (!answer) assert.equal(result.feedback?.correct, false);
    assert.equal(service.audioFile(user, listen.id), null);
    state = result.state;
  }
  assert.equal(state.session?.position, 4);
  assert.throws(() => service.answer(user, 10, read.id, "みず", 200), StarterReviewError);
  const events = readLearnerEvents(database, user).filter((event) => event.kind === "attempt" && !event.attemptId.startsWith("prior:"));
  assert.equal(events.length, 4);
  const items = events.map((event) => {
    assert.equal(event.kind, "attempt");
    assert.equal(event.strength, "strong");
    assert.ok(event.evidence && "dim" in event.evidence);
    assert.equal(event.reviewDue, event.evidence.dim === "读音");
    assert.equal(event.responseMs, event.evidence.item === "w.水.1" ? 321 : 200);
    const choice = choices.get(event.attemptId);
    assert.deepEqual(event.submission, event.attemptId === read.id ? { kind: "typed", value: "水" }
      : choice ? { kind: "choice", value: choice } : undefined);
    return event.evidence.item;
  });
  assert.deepEqual(new Set(items), new Set(firstWords));
});

test("产出以中文提示，接受日文写法和读音，听辨与产出分开计算", (t) => {
  const database = openDatabase(":memory:");
  t.after(() => database.close());
  const service = new StarterReview(database, catalog, () => time);
  complete(database);
  for (const item of firstWords) priorAttempt(database, item, "听辨", time);
  let state = service.start(user, 2);
  for (const answer of ["sore", "これ", "水", "ocha"]) {
    const question = state.session?.question;
    assert.equal(question?.kind, "produce");
    if (answer === "ocha") assert.equal(question.consonantHint, "och");
    if (answer === "水") {
      assert.equal(question.prompt, "喝的水");
      assert.equal(question.consonantHint, "mz");
    }
    const result = service.answer(user, 2, question.id, answer, null);
    assert.equal(result.feedback?.correct, true);
    state = result.state;
  }
  assert.equal(state.due, 0);
  assert.ok(state.nextDue && Date.parse(state.nextDue) > time.getTime());
  assert.deepEqual(service.start(user, 2), state);
  const newDimensions = readLearnerEvents(database, user).flatMap((event) => event.kind === "attempt" && event.evidence &&
    "dim" in event.evidence && !event.attemptId.startsWith("prior:") ? [event.evidence.dim] : []);
  assert.deepEqual(newDimensions, ["产出", "产出", "产出", "产出"]);
});

test("看汉字写读音时接受同义的假名和罗马字变体，异义条目给出语义提示", (t) => {
  const word = catalog.knowledgePoints.find((item) => item.type === "word");
  assert.ok(word?.type === "word");
  const custom = {
    ...catalog, knowledgePoints: [...catalog.knowledgePoints,
      { ...word, id: "word.monthly", form: "毎月", reading: "まいつき", alternate_readings: ["まいげつ"], sense: "每月" },
      { ...word, id: "word.duration", form: "一月", reading: "ひとつき", sense: "一个月" },
      { ...word, id: "word.january", form: "一月", reading: "いちがつ", sense: "一月份" },
    ],
    starterLessons: catalog.starterLessons.map((lesson) => ({ ...lesson, targets: ["word.monthly", "word.duration"] })),
  };
  for (const input of ["まいつき", "まいげつ", "maigetsu"]) {
    const database = openDatabase(":memory:");
    t.after(() => database.close());
    complete(database);
    priorAttempt(database, "word.monthly", "读音", new Date("2026-11-23T00:00:00.000Z"));
    priorAttempt(database, "word.duration", "读音", new Date("2026-11-27T00:00:00.000Z"));
    const service = new StarterReview(database, custom, () => time);
    const first = service.start(user, 2).session?.question;
    assert.ok(first?.kind === "read" && first.prompt === "毎月");
    const graded = service.answer(user, 2, first.id, input, null);
    assert.equal(graded.feedback?.correct, true);
    assert.deepEqual(graded.feedback?.alternateReadings, ["まいげつ"]);
    const second = graded.state.session?.question;
    assert.ok(second?.kind === "read" && second.prompt === "一月");
    assert.equal(second.hint, "一个月");
    assert.equal(service.answer(user, 2, second.id, "いちがつ", null).feedback?.correct, false);
  }
});
