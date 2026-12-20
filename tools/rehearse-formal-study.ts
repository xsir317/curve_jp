import assert from "node:assert/strict";
import { ReviewTrace } from "./study-rehearsal.ts";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { GET as getAudio, HEAD as headAudio } from "../src/app/api/formal-review/audio/[asset]/route.ts";
import { GET as getReview, POST as postReview } from "../src/app/api/v1/formal-review/route.ts";
import { GET as getN3 } from "../src/app/api/v1/n3-study/route.ts";
import { GET as getToday } from "../src/app/api/v1/study/route.ts";
import { loadContent } from "../src/content/load.ts";
import { getN3FormalStudyCourse } from "../src/content/n3-course.ts";
import { getN4Course } from "../src/content/n4-course.ts";
import type { N4StudyState } from "../src/domain/n4-study-session.ts";
import type { StudyState } from "../src/domain/study.ts";
import { Accounts } from "../src/server/accounts.ts";
import { getDatabase } from "../src/server/database.ts";
import { getFormalStudyServices } from "../src/server/formal-study-services.ts";
import { recordFormalStudyEncounter, saveFormalStudySession } from "../src/server/formal-study-store.ts";
import { readLearnerEvents } from "../src/server/learner-events.ts";
import { configuredN5StudyCourse } from "../src/server/n5-study.ts";

assert.equal(process.env.CURVE_DB_PATH, ":memory:", "只在内存学员库中运行隔离验收。");
assert.equal(process.env.NODE_ENV, "production", "验证邀请试用的实际开放条件。");
const database = getDatabase();
const accounts = new Accounts(database);
const { n5, n4, n3 } = getFormalStudyServices();
assert.ok(n5 && n4 && n3, "挂载实际的 N5、N4、N3 三个审定包。");

const register = (startingLevel: "beginner" | "N3", name: string = startingLevel) => {
  const session = accounts.register({ username: `rehearsal-${name}`, password: randomUUID(), inviteCode: accounts.createInvite() });
  accounts.saveProfile(session.userId, { goals: ["jlpt"], domains: [], minutes: 10, startingLevel,
    ...(startingLevel === "N3" && { supplementalLevels: ["N4", "N5"] }) });
  return session;
};
const beginner = register("beginner");
const learner = register("N3");
const earlyN3 = register("beginner", "previous-N3");
const origin = "http://curve.test";
const bearer = (token: string) => ({ cookie: `curve_session=${token}` });
const request = (path: string, token = learner.token, init?: RequestInit) => new Request(`${origin}${path}`, {
  ...init, headers: { ...bearer(token), origin, ...init?.headers },
});
const responseState = async (response: Response): Promise<N4StudyState> => {
  assert.equal(response.status, 200, `学习请求返回 ${response.status}`);
  return response.json();
};
async function learningRequest(send: () => Promise<Response> | Response) {
  const response = await send();
  if (response.status !== 429) return response;
  const seconds = Number(response.headers.get("retry-after"));
  assert.ok(seconds > 0 && seconds <= 10, "隔离验收只重试短时学习请求限流。");
  await delay(seconds * 1000);
  return send();
}

assert.equal((await (await getToday(request("/api/v1/study", beginner.token))).json()).n3StudyEnabled, undefined);
assert.equal((await responseState(await getN3(request("/api/v1/n3-study", beginner.token)))).phase, "locked");
assert.equal((await (await getToday(request("/api/v1/study"))).json()).n3StudyEnabled, true);
assert.equal((await responseState(await getN3(request("/api/v1/n3-study")))).phase, "ready");

const direct = configuredN5StudyCourse(loadContent());
const level4 = getN4Course();
const level3 = getN3FormalStudyCourse();
assert.ok(direct && level4 && level3);
const n5Card = direct.units.find(({ questions }) => questions.some((question) => question.audio?.includes("n5review")));
const n4Questions = level4.modules.flatMap(({ lessons }) => lessons.flatMap(({ questions }) => questions));
const n3Questions = level3.modules.flatMap(({ lessons }) => lessons.flatMap(({ questions }) => questions));
const n4Audio = n4Questions.find(({ audio, audioClips, evidence }) => (audio || audioClips?.length) && evidence !== "weak");
const shared4 = n4Questions.find((question) => question.evidence !== "weak" && n3Questions.some((higher) =>
  higher.item === question.item && higher.dimension === question.dimension));
const shared3 = shared4 && n3Questions.find(({ item, dimension }) => item === shared4.item && dimension === shared4.dimension);
const independent3 = n3Questions.find(({ item, dimension }) => dimension === "读音" && item !== shared3?.item);
assert.ok(n5Card && n4Audio && shared4 && shared3 && independent3);
const legacyStep = { id: randomUUID(), kind: "question", question: independent3 };
const legacySession = randomUUID();
saveFormalStudySession(database, earlyN3.userId, "N3", { id: legacySession, cursor: 0, day: null, feedback: null,
  plan: JSON.stringify({ version: "legacy-N3", mode: "lesson", title: "旧试用课次", steps: [legacyStep] }) });
assert.equal((await responseState(await getN3(request("/api/v1/n3-study", earlyN3.token)))).session?.id, legacySession);
const occurredAt = new Date().toISOString();
for (const [level, targetId] of [["N5", n5Card.id], ["N4", n4Audio.cardId], ["N4", shared4.cardId],
  ["N3", shared3.cardId], ["N3", independent3.cardId]] as const) {
  recordFormalStudyEncounter(database, { userId: learner.userId, level, targetId, occurredAt });
}
const candidates = [n5, n4, n3].flatMap((service) => service.reviewCandidates(learner.userId));
const authored = new Map(candidates.map(({ question }) => [`${question.level}/${question.id}`, question]));
async function todayReview() {
  const response = await learningRequest(() => getToday(request("/api/v1/study")));
  assert.equal(response.status, 200);
  const { formalToday }: StudyState = await response.json();
  assert.ok(formalToday);
  return formalToday.review;
}
const sendReview = (action: object) => learningRequest(() => postReview(request("/api/v1/formal-review", learner.token, {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(action),
})));
const post = async (action: object) => responseState(await sendReview(action));
const start = { action: "review" };
const announced = await todayReview();
assert.ok(announced.available > 0);
assert.equal(announced.completedToday, undefined);
const [first, duplicate] = await Promise.all([post(start), post(start)]);
assert.deepEqual(duplicate.session, first.session);
assert.ok(first.session);
const active = await todayReview();
assert.equal(active.sharedInProgress, true);
assert.equal(active.completedToday, undefined, "预留整轮题目不代表已经完成");
// Another lesson introduces a new candidate after the regular review list has been set.
const late = n3Questions.find((entry) => entry.dimension === "读音" && entry.evidence !== "weak" &&
  !candidates.some(({ question }) => question.item === entry.item || question.cardId === entry.cardId));
assert.ok(late);
recordFormalStudyEncounter(database, { userId: learner.userId, level: "N3", targetId: late.cardId, occurredAt: new Date().toISOString() });
assert.ok(n3.reviewCandidates(learner.userId).some(({ question }) => question.id === late.id));
let state = first;
let bytesChecked = 0;
const trace = new ReviewTrace();
const distinct = new Set<string>();
const seenLevels = new Set<string>();
while (state.session) {
  assert.equal(state.reviewCompletedToday, undefined);
  const { id: sessionId, step } = state.session;
  if (step.kind === "card") {
    assert.ok(step.reviewPreview);
    trace.preview(step.card.id);
    state = await post({ action: "next", sessionId, stepId: step.id });
    continue;
  }
  assert.ok(step.question.level);
  const question = authored.get(`${step.question.level}/${step.question.id}`);
  assert.ok(question);
  const key = `${question.item}/${question.dimension}`;
  assert.equal(distinct.has(key), false, `重复安排 ${key}`);
  distinct.add(key);
  seenLevels.add(question.level);
  const audio = step.question.audio ?? step.question.audioClips?.[0]?.audio;
  if (audio) {
    const params = Promise.resolve({ asset: audio.split("/").at(-1)! });
    const header = await headAudio(request(audio, learner.token, { method: "HEAD" }), { params });
    assert.equal(header.status, 200);
    assert.equal(header.headers.get("content-type"), "audio/mpeg");
    const range = await getAudio(request(audio, learner.token, { headers: { range: "bytes=0-31" } }), { params });
    assert.equal(range.status, 206);
    assert.equal((await range.arrayBuffer()).byteLength, 32);
    assert.equal((await getAudio(request(audio, beginner.token), { params })).status, 404);
    bytesChecked += 32;
  }
  const refreshed = await responseState(await learningRequest(() => getReview(request("/api/v1/formal-review"))));
  assert.deepEqual(refreshed.session, state.session);
  const answer = { action: "answer", sessionId, stepId: step.id, attemptId: randomUUID(), answer: question.accepted[0], elapsedMs: 250 };
  trace.answer(step.id + ":" + answer.attemptId, question.cardId, question.estimatedSeconds);
  const feedback = await post(answer);
  assert.ok(feedback.session?.step.kind === "question" && feedback.session.step.feedback?.correct);
  assert.deepEqual(await post(answer), feedback);
  state = await post({ action: "next", sessionId, stepId: step.id });
}
assert.deepEqual([...seenLevels].sort(), ["N3", "N4", "N5"]);
assert.equal(distinct.size, announced.available, "按今日页最初公布的题量完成");
assert.equal(state.due, 0, "新到期项不能自动追加到当天的常规复习");
assert.equal(state.reviewCompletedToday, true);
assert.equal((await sendReview(start)).status, 409, "再次请求常规复习不能追加一轮");
const reopened = await responseState(await learningRequest(() => getReview(request("/api/v1/formal-review"))));
assert.equal(reopened.session, undefined);
assert.equal(reopened.due, 0);
assert.equal(reopened.reviewCompletedToday, true);
const completed = await todayReview();
assert.equal(completed.available, 0);
assert.equal(completed.inProgress, undefined);
assert.equal(completed.completedToday, true);
assert.ok(bytesChecked >= 64 && trace.seconds <= 600);
assert.ok(distinct.has(`${shared4.item}/${shared4.dimension}`));
const attempts = readLearnerEvents(database, learner.userId).filter((event) => event.kind === "attempt");
assert.equal(attempts.length, distinct.size);
trace.verify(attempts);
assert.ok(attempts.every(({ contentVersion, questionId, correct, reviewDue }) => contentVersion && questionId && correct && reviewDue));
assert.equal(readLearnerEvents(database, beginner.userId).length, 0);
console.log(JSON.stringify({ levels: [...seenLevels].sort(), uniqueAssessments: attempts.length, estimatedSeconds: trace.seconds, guided: trace.guided, bytesChecked }));
