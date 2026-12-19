import { consonantHint } from "./consonant-hint.ts";
import { createHash, randomInt, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { loadContent, type ContentCatalog } from "../content/load.ts";
import { resolveContentScope, studyContentForScope } from "../content/release-scope.ts";
import { EventSchema } from "../domain/learner.ts";
import type { StarterMasteryResult, StarterReviewFeedback, StarterReviewQuestion, StarterReviewResult, StarterReviewState, WordPracticeDimension } from "../domain/study.ts";
import { getDatabase } from "./database.ts";
import { gradeKanaAnswer } from "./kana-study.ts";
import { appendLearnerAttempt, appendStarterEvidenceEvent, readLearnerEvidence, readLearnerMilestoneTargets } from "./learner-events.ts";
import { studyDay } from "./learning-activity.ts";
import { isMastered, replayMastery, type MasteryCard } from "./mastery.ts";
import { assessedGrammarDimensions as grammarDimensions, wordMasteryDimensions } from "./mastery-dimensions.ts";
import { replayDeclarations } from "./starter-mastery.ts";
import { gradeSentence } from "./starter-study.ts";
import { planStudyDay, type StudyTarget } from "./study-planner.ts";
import { mixStudyQuestions, splitStudyGroups } from "./study-groups.ts";
import { groupedReviewContext, selectReviewChecks } from "./review-groups.ts";

type GrammarDimension = (typeof grammarDimensions)[number];
type ReviewDimension = WordPracticeDimension | GrammarDimension;
const questionSeconds = 30;
const reviewCardSeconds = 12;

type ReviewAnswer = {
  item: string; lessonId: string; text: string; reading: string; meaning: string;
  asset?: string;
  alternateReadings?: string[]; readingHint?: string;
};
type ReviewWord = ReviewAnswer & { cue: string; productionPrompt?: string };
type GrammarAnswer = { materialId?: string; acceptedWriting?: string };
type ReviewGrammar = ReviewAnswer & GrammarAnswer & { dim: GrammarDimension; prompt: string; hint: string };
type ReviewStep = ReviewAnswer & {
  question: StarterReviewQuestion; dim: ReviewDimension; reviewDue: boolean; correctOption?: string; spotCheckFor?: string;
  reviewGroup?: string; previewOrder?: number; previewSeen?: true;
} & GrammarAnswer;
type SavedFeedback = { questionId: string; value: StarterReviewFeedback };
type ReviewSession = { id: string; steps: ReviewStep[]; cursor: number; feedback: SavedFeedback | null };
type SessionRow = { id: string; questions_json: string; cursor: number; feedback_json: string | null };

function makeReviewCatalog(catalog: ContentCatalog) {
  const audioById = new Map(catalog.vocabularyAudio.flatMap(({ items, audio }) => items.map((id) => [id, audio] as const)));
  const itemById = new Map(catalog.knowledgePoints.filter((item) => item.type === "word").map((item) => [item.id, item]));
  const grammarById = new Map(catalog.knowledgePoints.filter((item) => item.type === "grammar").map((item) => [item.id, item]));
  const materials = new Map(catalog.materials.map((material) => [material.id, material]));
  const readingsByForm = new Map<string, Set<string>>();
  for (const word of itemById.values()) {
    const form = word.form.normalize("NFKC");
    const readings = readingsByForm.get(form) ?? new Set<string>();
    readings.add(word.reading);
    readingsByForm.set(form, readings);
  }
  const cues = new Map(catalog.starterLessons.flatMap((lesson) => Object.entries(lesson.readingPrompts ?? {})));
  const productionPrompts = new Map(catalog.starterLessons.flatMap((lesson) => Object.entries(lesson.productionPrompts ?? {})));
  return catalog.starterLessons.map(({ id, targets, grammarReview = [] }) => ({
    id, words: targets.flatMap((item): ReviewWord[] => {
      const word = itemById.get(item);
      if (!word) return [];
      const asset = audioById.get(item);
      const cue = cues.get(item) ?? word.sense;
      const alternateReadings = word.alternate_readings;
      const known = new Set([word.reading, ...(alternateReadings ?? [])]);
      const readingHint = [...(readingsByForm.get(word.form.normalize("NFKC")) ?? [])].some((reading) => !known.has(reading)) ? cue : undefined;
      return [{ item, lessonId: id, text: word.form, reading: word.reading, meaning: word.sense, cue, asset, alternateReadings, readingHint,
        productionPrompt: productionPrompts.get(item) }];
    }),
    grammar: grammarReview.flatMap((exercise): ReviewGrammar[] => {
      const { item, dimension: dim, hint, acceptedWriting } = exercise;
      const grammar = grammarById.get(item);
      if (!grammar || !targets.includes(item)) return [];
      const common = { item, lessonId: id, dim, hint, meaning: grammar.meaning, acceptedWriting };
      if (exercise.dimension === "接续") {
        return [{ ...common, prompt: exercise.prompt, text: exercise.answer, reading: exercise.answer }];
      }
      const material = materials.get(exercise.material);
      return material ? [{ ...common, materialId: material.id, prompt: material.zh, text: material.text, reading: material.reading }] : [];
    }),
  }));
}

function shuffled<T>(values: readonly T[]): T[] {
  const result = [...values];
  for (let index = result.length - 1; index > 0; index--) {
    const other = randomInt(index + 1);
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

function makeStep(word: ReviewWord, dim: ReviewDimension, reviewDue: boolean, cues: string[]): ReviewStep {
  const id = randomUUID();
  if (dim === "听辨") {
    const correctOption = randomUUID();
    const distractors = shuffled(cues.filter((cue) => cue !== word.cue)).slice(0, 3);
    const options = shuffled([{ id: correctOption, label: word.cue }, ...distractors.map((label) => ({ id: randomUUID(), label }))]);
    const question = { id, kind: "listen" as const, audio: `/api/starter-review/audio/${id}`, options };
    return { ...word, dim, reviewDue, question, correctOption };
  }
  const prompt = dim === "读音" ? word.text : word.productionPrompt ?? word.cue;
  const hint = dim === "读音" && word.readingHint ? { hint: word.readingHint } : {};
  return { ...word, dim, reviewDue, question: { id, kind: dim === "读音" ? "read" : "produce", prompt, ...hint } };
}

function makeGrammarStep({ prompt, hint, ...answer }: ReviewGrammar, reviewDue: boolean): ReviewStep {
  const kind = answer.dim === "接续" ? "grammar-connection" : "grammar-production";
  return { ...answer, reviewDue, question: { id: randomUUID(), kind, prompt, hint } };
}

function isGrammarQuestion(question: StarterReviewQuestion): question is Extract<StarterReviewQuestion, { kind: "grammar-connection" | "grammar-production" }> {
  return question.kind === "grammar-connection" || question.kind === "grammar-production";
}

function contentVersion(step: ReviewStep) {
  const { question, item, text, reading, meaning, asset } = step;
  const prompt = question.kind === "listen" ? question.options.map(({ label }) => label).sort() : question.prompt;
  const fields = [question.kind, item, prompt, text, reading, meaning, question.kind === "listen" ? asset : null];
  if (isGrammarQuestion(question)) fields.push(question.hint, step.materialId, step.acceptedWriting);
  const readingRules = [step.alternateReadings, step.readingHint];
  return createHash("sha256").update(JSON.stringify(readingRules.some(Boolean) ? [...fields, ...readingRules] : fields)).digest("hex");
}

function grade(step: ReviewStep, answer: string) {
  const { question } = step;
  if (question.kind === "listen") {
    if (answer === "") return false;
    if (!question.options.some(({ id }) => id === answer)) throw new StarterReviewError("请选择当前题目的选项。");
    return answer === step.correctOption;
  }
  if (isGrammarQuestion(question)) {
    return gradeSentence(step, answer) || Boolean(step.acceptedWriting &&
      gradeSentence({ text: step.acceptedWriting, reading: step.reading }, answer));
  }
  return [step.reading, ...(step.alternateReadings ?? [])].some((reading) => gradeKanaAnswer(reading, answer, false)) || (question.kind === "produce" &&
    answer.normalize("NFKC").trim() === step.text.normalize("NFKC"));
}

function target(id: string, dims: readonly ReviewDimension[]): StudyTarget<ReviewDimension> {
  return { id, dimensions: dims, prerequisites: [], introductionSeconds: 0, answerSeconds: questionSeconds };
}

function previewSteps(session: ReviewSession | null) {
  const step = session?.steps[session.cursor];
  return session && step?.reviewGroup && !step.previewSeen
    ? session.steps.slice(session.cursor).filter(({ reviewGroup }) => reviewGroup === step.reviewGroup)
      .sort((left, right) => (left.previewOrder ?? 0) - (right.previewOrder ?? 0)) : [];
}

export class StarterReviewError extends Error {}

export class StarterReview {
  readonly #database: DatabaseSync;
  readonly #catalog: ReturnType<typeof makeReviewCatalog>;
  readonly #clock: () => Date;

  constructor(database: DatabaseSync, catalog: ContentCatalog, clock: () => Date = () => new Date()) {
    this.#database = database;
    this.#catalog = makeReviewCatalog(catalog);
    this.#clock = clock;
  }

  #session(user: string, declarations: ReturnType<typeof replayDeclarations>): ReviewSession | null {
    const row = this.#database.prepare(`
      SELECT id, questions_json, cursor, feedback_json FROM starter_review_sessions WHERE user_id = ?
    `).get(user) as SessionRow | undefined;
    if (!row) return null;
    const steps = (JSON.parse(row.questions_json) as ReviewStep[]).filter((step, index) =>
      index < row.cursor || step.spotCheckFor === declarations.get(step.item)?.id);
    return {
      id: row.id, cursor: row.cursor, steps,
      feedback: row.feedback_json ? JSON.parse(row.feedback_json) : null,
    };
  }

  #transaction<T>(action: () => T): T {
    this.#database.exec("BEGIN IMMEDIATE");
    try {
      const result = action();
      this.#database.exec("COMMIT");
      return result;
    } catch (error) {
      this.#database.exec("ROLLBACK");
      throw error;
    }
  }

  #projection(user: string, now: Date, history = readLearnerEvidence(this.#database, user)) {
    const complete = readLearnerMilestoneTargets(this.#database, user, "starter_completed");
    const words = new Map<string, ReviewWord>();
    const grammar = new Map<string, Map<GrammarDimension, ReviewGrammar>>();
    for (const lesson of this.#catalog) {
      if (!complete.has(lesson.id)) continue;
      for (const word of lesson.words) if (!words.has(word.item)) words.set(word.item, word);
      for (const exercise of lesson.grammar) {
        const byDimension = grammar.get(exercise.item) ?? new Map();
        if (!byDimension.has(exercise.dim)) byDimension.set(exercise.dim, exercise);
        grammar.set(exercise.item, byDimension);
      }
    }
    const cues = [...new Set([...words.values()].map(({ cue }) => cue))];
    const wordDimensions = new Map([...words].map(([id, word]) => [id, wordMasteryDimensions(word.text, Boolean(word.asset && cues.length > 1))]));
    const events = history.filter((event) =>
      "item" in event && (words.has(event.item) || grammar.has(event.item)));
    const day = studyDay(now);
    const reviewedToday = new Set(events.flatMap((event) => "outcome" in event && event.context === groupedReviewContext &&
      studyDay(new Date(event.ts)) === day ? [event.item] : []));
    const declarations = replayDeclarations(events, user, now);
    const mastery = replayMastery(events, user, now).filter((card) => {
      if (card.dim === "接续" || card.dim === "产出") {
        if (grammar.get(card.item)?.has(card.dim)) return true;
      }
      return wordDimensions.get(card.item)?.some((dim) => dim === card.dim) ?? false;
    });
    const byItem = new Map<string, Map<MasteryCard["dim"], MasteryCard>>();
    for (const card of mastery) {
      const cards = byItem.get(card.item) ?? new Map();
      cards.set(card.dim, card);
      byItem.set(card.item, cards);
    }

    const scheduledMastery = mastery.filter(({ item }) => !declarations.has(item));
    const ready = new Set(scheduledMastery.filter(({ due }) => Date.parse(due) <= now.getTime()).map(({ item }) => item));
    const scheduled: StudyTarget<ReviewDimension>[] = [];
    const firstPractice: StudyTarget<ReviewDimension>[] = [];
    for (const word of words.values()) {
      const cards = byItem.get(word.item);
      const declaration = declarations.get(word.item);
      if (declaration) {
        if (declaration.owner === "formal") continue;
        const dim = /\p{Script=Han}/u.test(word.text) ? "读音" : "产出";
        if (Date.parse(declaration.due) <= now.getTime()) ready.add(word.item);
        scheduled.push(target(word.item, [dim]));
        // The declaration changes the planned date without altering the replayed FSRS evidence.
        scheduledMastery.push({ user, item: word.item, dim, due: declaration.due, stability: 0, difficulty: 0,
          retrievability: cards?.get(dim)?.retrievability ?? 0, lastOutcome: "pass", hasPassed: false });
        continue;
      }
      const dimensions = wordDimensions.get(word.item) ?? [];
      const known = dimensions.filter((dim) => cards?.has(dim));
      if (known.length) scheduled.push(target(word.item, known));
      const missing = dimensions.includes("听辨") && !cards?.has("听辨") ? "听辨" : !cards?.has("产出") ? "产出" : null;
      if (missing) {
        firstPractice.push(target(word.item, [missing]));
        ready.add(word.item);
      }
    }
    for (const [id, exercises] of grammar) {
      if (declarations.has(id)) continue;
      const cards = byItem.get(id);
      const known = grammarDimensions.filter((dim) => cards?.has(dim));
      if (known.length) scheduled.push(target(id, known));
      const missing = grammarDimensions.find((dim) => exercises.has(dim) && !cards?.has(dim));
      if (missing) {
        firstPractice.push(target(id, [missing]));
        ready.add(id);
      }
    }

    for (const item of reviewedToday) ready.delete(item);
    const dueDates = scheduledMastery.filter(({ item }) => !reviewedToday.has(item)).map(({ due }) => due);
    if (reviewedToday.size) dueDates.push(new Date(Date.parse(`${day}T00:00:00+08:00`) + 86_400_000).toISOString());
    return { words, grammar, cues, mastery, scheduledMastery, declarations, scheduled, firstPractice, wordDimensions, byItem,
      reviewedToday, due: ready.size, nextDue: dueDates.sort()[0] ?? null };
  }

  #view(session: ReviewSession | null, { due, nextDue }: Pick<StarterReviewState, "due" | "nextDue">): StarterReviewState {
    const pending = previewSteps(session);
    const current = session?.steps[session.cursor];
    const question = current?.question;
    return { due, nextDue, session: session && {
      id: session.id, position: Math.min(session.cursor + 1, session.steps.length), total: session.steps.length,
      question: question?.kind === "produce"
        ? { ...question, consonantHint: consonantHint(current?.reading) } : question ?? null,
      ...(pending.length && { preview: { id: pending[0].reviewGroup!, cards: pending.map(({ text, reading, meaning, asset, question }) =>
        ({ text, reading, meaning, ...(asset && { audio: `/api/starter-review/audio/${question.id}-preview` }) })) } }),
    } };
  }

  view(user: string, _minutes: number): StarterReviewState {
    const projected = this.#projection(user, this.#clock());
    return this.#view(this.#session(user, projected.declarations), projected);
  }

  declare(user: string, _minutes: number, item: string): StarterMasteryResult {
    return this.#transaction(() => {
      const now = this.#clock();
      const before = this.#projection(user, now);
      if (!before.words.has(item)) throw new StarterReviewError("完成这课后可以声明已完全掌握这个词。");
      if (!before.declarations.has(item)) {
        const declarationId = randomUUID();
        appendStarterEvidenceEvent(this.#database, `mastery:${declarationId}`,
          { user, item, kind: "declare_mastered", declaration_id: declarationId, ts: now.toISOString() });
      }
      const projected = this.#projection(user, now);
      return { state: this.#view(this.#session(user, projected.declarations), projected), nextDue: projected.declarations.get(item)!.due };
    });
  }

  start(user: string, minutes: number, focus?: WordPracticeDimension, grouped = false): StarterReviewState {
    return this.#transaction(() => {
      const now = this.#clock();
      const projected = this.#projection(user, now);
      const prior = this.#session(user, projected.declarations);
      if (prior && prior.cursor < prior.steps.length) return this.#view(prior, projected);

      const input = { date: studyDay(now), now };
      const focusedTargets = focus && [...projected.wordDimensions].flatMap(([id, dims]) =>
        dims.includes(focus) && !projected.declarations.has(id) ? [target(id, [focus])] : []);
      const eligibleTargets = (targets: StudyTarget<ReviewDimension>[]) => targets
        .filter(({ id }) => !projected.reviewedToday.has(id));
      const listingMinutes = grouped ? Math.max(minutes, (projected.words.size + projected.grammar.size) * questionSeconds / 60) : minutes;
      const due = planStudyDay({ ...input, budgetMinutes: listingMinutes, targets: eligibleTargets(focusedTargets || projected.scheduled),
        mastery: projected.scheduledMastery, reviewOnly: true, oneReviewPerItem: true });
      const seen = new Set(due.steps.map(({ item }) => item));
      const firstPractice = focus && focusedTargets ? focusedTargets.filter(({ id }) => !isMastered(projected.byItem.get(id)?.get(focus)))
        : projected.firstPractice;
      const intro = planStudyDay({ ...input, budgetMinutes: listingMinutes - due.estimatedSeconds / 60,
        targets: eligibleTargets(firstPractice.filter(({ id }) => !seen.has(id))), mastery: [] });
      const questions = [...due.steps, ...intro.steps].flatMap((step) => {
        if (step.kind === "learn") return [];
        const word = projected.words.get(step.item);
        const reviewDue = step.kind === "review";
        if (word) {
          const spotCheckFor = projected.declarations.get(step.item)?.id;
          return [{ ...makeStep(word, step.dim, reviewDue, projected.cues), spotCheckFor }];
        }
        const exercise = step.dim === "接续" || step.dim === "产出" ? projected.grammar.get(step.item)?.get(step.dim) : undefined;
        return exercise ? [makeGrammarStep(exercise, reviewDue)] : [];
      });
      const steps = grouped ? this.#groupSteps(user, questions, input.date, minutes) : questions;
      if (!steps.length) return this.#view(prior, projected);

      const session: ReviewSession = { id: randomUUID(), steps, cursor: 0, feedback: null };
      this.#database.prepare(`
        INSERT INTO starter_review_sessions (user_id, id, questions_json, cursor) VALUES (?, ?, ?, 0)
        ON CONFLICT(user_id) DO UPDATE SET id = excluded.id, questions_json = excluded.questions_json, cursor = 0, feedback_json = NULL
      `).run(user, session.id, JSON.stringify(steps));
      return this.#view(session, projected);
    });
  }

  #groupSteps(user: string, questions: ReviewStep[], day: string, minutes: number) {
    let seconds = minutes * 60;
    const regular = questions.filter(({ spotCheckFor }) => !spotCheckFor);
    const pending = selectReviewChecks(regular, ({ item }) => item, ({ dim }) => dim,
      readLearnerEvidence(this.#database, user), day, Infinity);
    const pendingItems = new Set(pending.map(({ item }) => item));
    const checks = [...questions.filter(({ spotCheckFor }) => spotCheckFor),
      ...pending.slice(0, Math.max(1, Math.floor(seconds / 210)))].slice(0, Math.floor(seconds / questionSeconds));
    seconds -= checks.length * questionSeconds;
    const guided = regular.filter(({ item }) => !pendingItems.has(item)).slice(0, Math.floor(seconds / (questionSeconds + reviewCardSeconds)));
    return [...checks, ...splitStudyGroups(guided).flatMap((group) => {
      const reviewGroup = randomUUID();
      const positions = new Map(group.map((step, index) => [step, index]));
      return mixStudyQuestions(group, ({ item }) => item, undefined, group.at(-1)?.item)
        .map((question) => ({ ...question, reviewGroup, previewOrder: positions.get(question) }));
    })];
  }

  continuePreview(user: string, previewId: string): StarterReviewState {
    return this.#transaction(() => {
      const projected = this.#projection(user, this.#clock());
      const session = this.#session(user, projected.declarations);
      const step = session?.steps[session.cursor];
      if (!session || step?.reviewGroup !== previewId) throw new StarterReviewError("复习小组已更新，请重新载入后继续。");
      if (!step.previewSeen) {
        for (const question of previewSteps(session)) question.previewSeen = true;
        this.#database.prepare("UPDATE starter_review_sessions SET questions_json = ? WHERE user_id = ?")
          .run(JSON.stringify(session.steps), user);
      }
      return this.#view(session, projected);
    });
  }

  answer(user: string, _minutes: number, questionId: string, answer: string, responseMs: number | null): StarterReviewResult {
    return this.#transaction(() => {
      const now = this.#clock();
      const history = readLearnerEvidence(this.#database, user);
      const session = this.#session(user, replayDeclarations(history, user, now));
      if (session?.feedback?.questionId === questionId) {
        return { state: this.#view(session, this.#projection(user, now, history)), feedback: session.feedback.value };
      }
      const step = session?.steps[session.cursor];
      if (!session || !step || step.question.id !== questionId) throw new StarterReviewError("这道复习题已更新，请重新载入后继续。");

      const correct = grade(step, answer);
      const occurredAt = now.toISOString();
      const evidence = EventSchema.parse({
        user, item: step.item, dim: step.dim, outcome: correct ? "pass" : "fail",
        evidence: step.reviewGroup ? "weak" : "strong", modality: "typed",
        context: step.reviewGroup ? groupedReviewContext : `starter-review:${session.id}`, ts: occurredAt, response_ms: responseMs ?? undefined,
        ...(step.spotCheckFor && { spot_check_for: step.spotCheckFor }),
      });
      const appended = appendLearnerAttempt(this.#database, {
        userId: user, source: "starter", starterLessonId: step.lessonId, attemptId: questionId,
        occurredAt, responseMs, correct, reviewDue: step.reviewDue, contentVersion: contentVersion(step),
        evidence,
        submission: step.question.kind === "listen" ? (answer ? { kind: "choice", value: answer } : undefined)
          : { kind: "typed", value: answer },
      });
      if (appended) history.push(evidence);
      const projected = this.#projection(user, now, history);
      const declaredUntil = projected.declarations.get(step.item)?.due;
      const nextDue = declaredUntil ?? projected.mastery
        .find(({ item, dim }) => item === step.item && dim === step.dim)?.due ?? null;
      const feedback: StarterReviewFeedback = { correct, text: step.text, reading: step.reading, meaning: step.meaning, nextDue,
        ...(isGrammarQuestion(step.question) ? { kind: "grammar" } : { wordId: step.item }),
        ...(declaredUntil && { declaredUntil }),
        ...(step.alternateReadings?.length ? { alternateReadings: step.alternateReadings } : {}) };
      session.cursor++;
      session.feedback = { questionId, value: feedback };
      this.#database.prepare("UPDATE starter_review_sessions SET cursor = ?, questions_json = ?, feedback_json = ? WHERE user_id = ?")
        .run(session.cursor, JSON.stringify(session.steps), JSON.stringify(session.feedback), user);
      return { state: this.#view(session, projected), feedback };
    });
  }

  audioFile(user: string, questionId: string): string | null {
    const session = this.#session(user, replayDeclarations(readLearnerEvidence(this.#database, user), user, this.#clock()));
    if (questionId.endsWith("-preview")) {
      return previewSteps(session).find(({ question }) => `${question.id}-preview` === questionId)?.asset ?? null;
    }
    const step = session?.steps[session.cursor];
    return step?.question.id === questionId && step.question.kind === "listen" ? step.asset ?? null : null;
  }
}

let starterReview: StarterReview | undefined;

export function getStarterReview() {
  return starterReview ??= new StarterReview(getDatabase(), studyContentForScope(loadContent(), resolveContentScope()));
}
