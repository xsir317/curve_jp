import assert from "node:assert/strict";
import { loadN3CoursePackage } from "../src/content/n3-course.ts";
import type { N3Course, N3Question } from "../src/domain/n4-study.ts";
import { openDatabase } from "../src/server/database.ts";
import { recordFormalStudyEncounter, saveFormalStudySession } from "../src/server/formal-study-store.ts";
import { readLearnerEvents } from "../src/server/learner-events.ts";
import { N3StudyService } from "../src/server/n3-study.ts";

const [baseline, candidate, ...extra] = process.argv.slice(2);
if (!baseline || !candidate || extra.length) {
  throw new Error("用法：node tools/rehearse-n3-question-revision.ts <对照教学包目录> <候选教学包目录>");
}

const oldCourse = loadN3CoursePackage(baseline).course;
const newCourse = loadN3CoursePackage(candidate).course;
assert.notEqual(oldCourse.version, newCourse.version, "必须用不同版本的审定包演练。");

const lessons = (course: N3Course) => course.modules.flatMap((module) => module.lessons);
const oldLessons = lessons(oldCourse);
const newLessons = lessons(newCourse);
assert.deepEqual(newLessons.map(({ id }) => id), oldLessons.map(({ id }) => id));
const teachingIds = (course: N3Course) => lessons(course).flatMap(({ cards }) => cards.map(({ id, pointIds }) => ({ id, pointIds })));
assert.deepEqual(teachingIds(newCourse), teachingIds(oldCourse), "既有卡片和知识点身份必须保持稳定。");

const oldLesson = oldLessons[0];
const newLesson = newLessons[0];
const meaningId = "n3-c18796bfd9-01"; // 期間，外部复核指出的首课动态干扰项。
const oldQuestions = new Map(oldLesson.questions.map((question) => [question.id, question]));
const newQuestions = new Map(newLesson.questions.map((question) => [question.id, question]));
const previous = oldQuestions.get(meaningId);
const revised = newQuestions.get(meaningId);
assert.ok(previous?.distractors && revised?.distractors);
assert.notDeepEqual(revised.distractors, previous.distractors, "审稿标记的动态候选必须实际更新。");

function reachMeaning(service: N3StudyService, user: string, lessonId: string, questions: Map<string, N3Question>) {
  let session = service.start(user, lessonId).session;
  while (session && (session.step.kind !== "question" || session.step.question.id !== meaningId)) {
    const { id, step } = session;
    const request = { sessionId: id, stepId: step.id };
    if (step.kind === "question") {
      const expected = questions.get(step.question.id);
      assert.ok(expected);
      service.answer(user, { ...request, attemptId: step.id, answer: expected.accepted[0], elapsedMs: 200 });
    }
    session = service.next(user, request).session;
  }
  assert.ok(session?.step.kind === "question");
  return { session, step: session.step };
}

function rehearseRetainedVocabularyIdentity(database: ReturnType<typeof openDatabase>, currentService: N3StudyService) {
  const user = "n3-makoto-history";
  const item = "w.n3.n3-local-makoto";
  const lesson = oldLessons.find(({ questions }) => questions.some((question) => question.item === item));
  const question = lesson?.questions.find((entry) => entry.item === item && entry.dimension === "读音");
  assert.ok(lesson && question);
  const id = "n3-makoto-historical-lesson";
  const stepId = "n3-makoto-historical-reading";
  recordFormalStudyEncounter(database, { userId: user, level: "N3", targetId: question.cardId, occurredAt: "2026-12-05T03:00:00Z" });
  saveFormalStudySession(database, user, "N3", { id, cursor: 0, day: null, feedback: null,
    plan: JSON.stringify({ version: oldCourse.version, mode: "lesson", lessonId: lesson.id, title: lesson.title,
      steps: [{ id: stepId, kind: "question", question }] }) });

  const saved = currentService.view(user).session;
  assert.equal(saved?.id, id);
  assert.ok(saved.step.kind === "question" && saved.step.question.id === question.id);
  const answer = { sessionId: id, stepId, attemptId: "makoto-kept-reading", answer: question.accepted[0], elapsedMs: 250 };
  const result = currentService.answer(user, answer);
  assert.ok(result.session?.step.kind === "question" && result.session.step.feedback?.correct);
  currentService.next(user, answer);
  const attempt = readLearnerEvents(database, user).find((event) => event.kind === "attempt" && event.questionId === question.id);
  assert.ok(attempt?.kind === "attempt");
  assert.equal(attempt.contentVersion, oldCourse.version);
  assert.ok(attempt.evidence && "item" in attempt.evidence);
  assert.equal(attempt.evidence.item, item);
  const currentQuestions = newLessons.flatMap(({ questions }) => questions).filter((entry) => entry.item === item);
  assert.deepEqual(currentQuestions.map(({ id: questionId }) => questionId).sort(), ["n3-66f0a4d12b-01", "n3-66f0a4d12b-02"]);
  const latest = currentService.reviewCandidates(user).filter(({ question: entry }) => entry.item === item);
  assert.deepEqual(latest.map(({ question: entry }) => entry.id).sort(),
    currentQuestions.filter(({ evidence }) => evidence !== "weak").map(({ id: questionId }) => questionId).sort());
}

const database = openDatabase(":memory:");
try {
  const time = { clock: () => new Date("2026-12-05T03:00:00Z") };
  const previousService = new N3StudyService(database, oldCourse, time);
  const currentService = new N3StudyService(database, newCourse, time);
  const oldUser = "n3-r2-session";
  const newUser = "n3-r3-session";
  const pending = reachMeaning(previousService, oldUser, oldLesson.id, oldQuestions);
  assert.deepEqual(currentService.view(oldUser).session, pending.session, "升级后续学仍使用 r2 快照及实际抽到的选项。");
  const current = reachMeaning(currentService, newUser, newLesson.id, newQuestions);
  for (const [user, { session, step }, expected, version] of [
    [oldUser, pending, previous, oldCourse.version], [newUser, current, revised, newCourse.version],
  ] as const) {
    const { prompt, options } = step.question;
    assert.equal(prompt, expected.prompt);
    assert.ok(options?.length === 4 && new Set(options).size === 4);
    assert.ok(options?.includes(expected.accepted[0]));
    assert.ok(options.every((option) => option === expected.accepted[0] || expected.distractors?.includes(option)));
    const answer = { sessionId: session.id, stepId: step.id, attemptId: `${user}-${step.id}`,
      answer: expected.accepted[0], elapsedMs: 250 };
    const result = currentService.answer(user, answer);
    assert.ok(result.session?.step.kind === "question" && result.session.step.feedback?.correct);
    assert.deepEqual(currentService.answer(user, answer), result);
    const attempts = readLearnerEvents(database, user).filter((event) => event.kind === "attempt" && event.questionId === meaningId);
    assert.equal(attempts.length, 1);
    assert.equal(attempts[0].contentVersion, version);
  }
  rehearseRetainedVocabularyIdentity(database, currentService);
  console.log(JSON.stringify({ oldVersion: oldCourse.version, newVersion: newCourse.version,
    lessons: newLessons.length, cards: teachingIds(newCourse).length, oldSnapshot: true, newGrading: true, retainedVocabularyIdentity: true }));
} finally {
  database.close();
}
