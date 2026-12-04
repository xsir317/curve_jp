import { randomInt, randomUUID } from "node:crypto";
import { toHiragana } from "wanakana";
import type { ContentCatalog } from "../content/load.ts";
import { MASTERY_DIMENSIONS_BY_TYPE, type KanaConceptLesson, type KanaDiscrimination, type KanaParticleNote } from "../domain/content.ts";
import { EventSchema, type LearnerEvent } from "../domain/learner.ts";
import type { KanaReadingFocus, SokuonFocus, StudyFeedback } from "../domain/study.ts";
import type { KanaAudioRef } from "./kana-audio.ts";
import { katakanaPracticeWords } from "./katakana-content.ts";
import {
  gradeKanaAnswer, isKanaMastered, kanaAnswerSeconds, kanaIntroductionSeconds, planKanaDay,
  type KanaDailyPlan, type KanaItem, type KanaMastery, type KanaScript,
} from "./kana-study.ts";

export type KanaStep = {
  id: string;
  kind: "learn" | "read" | "listen" | "contrast" | "word" | "exit";
  kana: string;
  item?: string;
  audioRef?: KanaAudioRef;
  // Compatibility fields on older snapshots and on snapshots prepared for rollback.
  asset?: string;
  trialAsset?: string;
  options?: string[];
  sokuonPair?: string;
  due?: boolean;
  retry?: boolean;
  meaning?: string;
};

const practiceStepSeconds = 12;
const practicePairSeconds = practiceStepSeconds * 2;
const exitQuestionCount = 20;
const exitPassCount = 18;

const stepSeconds: Record<KanaStep["kind"], number> = {
  learn: kanaIntroductionSeconds, read: kanaAnswerSeconds, listen: kanaAnswerSeconds,
  contrast: practiceStepSeconds, word: practiceStepSeconds, exit: kanaAnswerSeconds,
};

export function estimatedKanaStepSeconds(step: KanaStep) {
  return step.kind === "learn" && step.sokuonPair ? practiceStepSeconds : stepSeconds[step.kind];
}

function canUseContrast({ options }: KanaDiscrimination, available: ReadonlySet<string>, conceptMarks: ReadonlySet<string>) {
  return options.every(({ kana, audio }) => audio && [...kana].every((char) => available.has(char) || conceptMarks.has(char)));
}

export function didPassKanaExit(exit: { total: number; correct: number } | undefined) {
  return exit?.total === exitQuestionCount && exit.correct >= exitPassCount;
}

export class KanaLesson {
  readonly items: readonly KanaItem[];
  readonly #allKana: readonly KanaItem[];
  readonly #script: KanaScript;
  readonly #catalog: ContentCatalog;
  readonly #byId: Map<string, KanaItem>;
  readonly #particleNotes: ReadonlyMap<string, KanaParticleNote>;
  readonly #contrastById: ReadonlyMap<string, KanaDiscrimination>;
  readonly #conceptByPair: ReadonlyMap<string, KanaConceptLesson>;
  readonly #conceptMarks: ReadonlySet<string>;
  readonly #resolveAudio: (step: KanaStep) => string | null;

  constructor(catalog: ContentCatalog, conceptMarks: ReadonlySet<string>, resolveAudio: (step: KanaStep) => string | null,
    script: KanaScript = "hiragana") {
    this.#catalog = catalog;
    this.#script = script;
    this.#allKana = catalog.knowledgePoints.filter((item) => item.type === "kana");
    const scriptForm = script === "hiragana" ? /^[ぁ-ゖ]$/u : /^[ァ-ヶ]$/u;
    this.items = this.#allKana.filter(({ form }) => scriptForm.test(form));
    this.#byId = new Map(this.items.map((item) => [item.id, item]));
    this.#particleNotes = new Map(catalog.kanaParticleNotes.flatMap((note) => {
      const form = this.#byId.get(note.kanaId)?.form;
      return form ? [[form, note] as const] : [];
    }));
    this.#contrastById = new Map(catalog.kanaDiscrimination.map((pair) => [pair.id, pair]));
    this.#conceptByPair = new Map(catalog.kanaConcepts.flatMap((lesson) =>
      lesson.check.pairs.map((id) => [id, lesson] as const)));
    this.#conceptMarks = conceptMarks;
    this.#resolveAudio = resolveAudio;
  }

  #plan(day: string, now: Date, minutes: number, mastery: KanaMastery[]) {
    const input = { date: day, now, budgetMinutes: minutes, kana: this.#allKana, mastery, script: this.#script };
    const full = planKanaDay(input);
    if (this.#script === "katakana") {
      const withWord = this.#eligibleLoanwords(mastery).length > 0;
      return withWord && minutes >= 2 ? planKanaDay({ ...input, budgetMinutes: minutes - practiceStepSeconds / 60 }) : full;
    }
    if (minutes < 2 || !full.steps.some(({ kind }) => kind === "learn")) return full;
    const withPracticeTime = planKanaDay({ ...input, budgetMinutes: minutes - practicePairSeconds / 60 });
    return withPracticeTime.steps.some(({ kind }) => kind === "learn") ? withPracticeTime : full;
  }

  #availableKana(plan: KanaDailyPlan, mastery: KanaMastery[]) {
    const available = new Set<string>();
    for (const { item } of plan.steps) {
      const kana = this.#byId.get(item);
      if (kana) available.add(kana.form);
    }
    for (const state of mastery) {
      const kana = this.#byId.get(state.item);
      if (kana && state.hasPassed) available.add(kana.form);
    }
    return available;
  }

  dailyPlan(day: string, now: Date, minutes: number, mastery: KanaMastery[], events: LearnerEvent[]) {
    const plan = this.#plan(day, now, minutes, mastery);
    const available = this.#availableKana(plan, mastery);
    const normal = { plan, available, sokuon: undefined };
    if (this.#script === "katakana" || this.#catalog.kanaConcepts.length === 0) return normal;

    const read = new Set(events.flatMap((event) =>
      "kind" in event && event.kind === "concept_read" ? [event.concept] : []));
    const mastered = new Set(mastery.filter(isKanaMastered).map(({ item, dim }) => `${item}:${dim}`));
    const choosePair = (kana: ReadonlySet<string>) => {
      for (const { concept, body, check } of this.#catalog.kanaConcepts) {
        if (read.has(concept.id)) continue;
        const { trigger, applies_to } = concept;
        const ready = trigger.mode === "at_first"
          ? this.items.some(({ id, form }) => applies_to.includes(id) && kana.has(form))
          : applies_to.filter((id) => MASTERY_DIMENSIONS_BY_TYPE.kana.every((dim) =>
            mastered.has(`${id}:${dim}`))).length >= trigger.min_mastered;
        if (!ready) continue;
        const marks = new Set([body.prompt]);
        for (const id of check.pairs) {
          const pair = this.#contrastById.get(id);
          if (pair && canUseContrast(pair, kana, marks)) return { pair, prompt: body.prompt };
        }
      }
    };
    const sokuon = choosePair(available);
    if (!sokuon) return normal;
    if (minutes * 60 - plan.estimatedSeconds >= practicePairSeconds) return { plan, available, sokuon };

    // Reserve time even in a one-minute lesson when the pair is already familiar.
    const shorter = planKanaDay({ date: day, now, budgetMinutes: minutes - practicePairSeconds / 60, kana: this.#allKana, mastery });
    const earlier = this.#availableKana(shorter, mastery);
    const ready = choosePair(earlier);
    return ready ? { plan: shorter, available: earlier, sokuon: ready } : normal;
  }

  #words(available: ReadonlySet<string>) {
    const words = new Set<string>();
    for (const record of this.#catalog.vocabularySkeleton) {
      for (const reading of record.readings) {
        if (reading.length >= 2 && [...reading].every((char) => available.has(char))) words.add(reading);
      }
    }
    return [...words];
  }

  #eligibleLoanwords(mastery: KanaMastery[]) {
    const verified = new Set(mastery.filter(({ hasPassed }) => hasPassed).map(({ item, dim }) => `${item}:${dim}`));
    return katakanaPracticeWords.filter(({ prerequisites }) => prerequisites.every((id) =>
      MASTERY_DIMENSIONS_BY_TYPE.kana.every((dim) => verified.has(`${id}:${dim}`))));
  }

  dailySteps(day: string, now: Date, minutes: number, mastery: KanaMastery[],
    events: LearnerEvent[], reviewOnly: boolean): KanaStep[] {
    const { plan, available, sokuon } = reviewOnly
      ? { plan: planKanaDay({ date: day, now, budgetMinutes: minutes, kana: this.#allKana, mastery, script: this.#script, reviewOnly: true }), available: new Set<string>(), sokuon: undefined }
      : this.dailyPlan(day, now, minutes, mastery, events);
    const entries = reviewOnly ? plan.steps.filter(({ kind }) => kind === "review") : plan.steps;
    const steps = entries.map<KanaStep>((entry) => {
      const item = this.#byId.get(entry.item);
      if (!item) throw new Error(`缺少假名知识点 ${entry.item}`);
      return {
        id: randomUUID(), item: item.id, kana: item.form,
        audioRef: item.audio ? { kind: "kana", itemId: item.id } : undefined,
        kind: entry.kind === "learn" ? "learn" : entry.dim === "认读" ? "read" : "listen", due: entry.kind === "review",
      };
    });
    const practiceSeconds = minutes * 60 - plan.estimatedSeconds;
    if (this.#script === "katakana") {
      const words = !reviewOnly && practiceSeconds >= practiceStepSeconds ? this.#eligibleLoanwords(mastery) : [];
      if (words.length) {
        const { form, meaning } = words[randomInt(words.length)];
        steps.push({ id: randomUUID(), kind: "word", kana: form, meaning });
      }
      return steps;
    }
    if (reviewOnly || (!sokuon && (!steps.length || practiceSeconds < practiceStepSeconds))) return steps;

    const contrasts = !sokuon && practiceSeconds >= practicePairSeconds
      ? this.#catalog.kanaDiscrimination.filter((pair) => canUseContrast(pair, available, this.#conceptMarks)) : [];
    const pair = sokuon?.pair ?? (contrasts.length ? contrasts[randomInt(contrasts.length)] : undefined);
    if (sokuon) {
      steps.push({ id: randomUUID(), kind: "learn", kana: sokuon.prompt, sokuonPair: sokuon.pair.id });
    } else {
      const words = this.#words(available).filter(word => !pair?.options.some(({ kana }) => kana === word));
      if (words.length) steps.push({ id: randomUUID(), kind: "word", kana: words[randomInt(words.length)] });
    }
    if (pair) {
      const { options } = pair;
      const target = options[randomInt(options.length)];
      steps.push({
        id: randomUUID(), kind: "contrast", kana: target.kana,
        audioRef: { kind: "contrast", pairId: pair.id, optionKana: target.kana },
        options: options.map(({ kana }) => kana), sokuonPair: sokuon?.pair.id,
      });
    }
    return steps;
  }

  exitSteps(): KanaStep[] | null {
    const words = this.#script === "katakana" ? katakanaPracticeWords.map(({ form }) => form)
      : this.#words(new Set(this.items.map(({ form }) => form)));
    const steps: KanaStep[] = [];
    while (steps.length < exitQuestionCount && words.length) {
      const [kana] = words.splice(randomInt(words.length), 1);
      steps.push({ id: randomUUID(), kind: "exit", kana });
    }
    return steps.length === exitQuestionCount ? steps : null;
  }

  #particleMaterial(note: KanaParticleNote) {
    return this.#catalog.materials.find(({ id }) => id === note.exampleId);
  }

  #readingFocus(kana: KanaItem, learnQuestionId?: string): KanaReadingFocus | undefined {
    const note = this.#particleNotes.get(kana.form);
    if (!note) return undefined;
    const material = this.#particleMaterial(note);
    return {
      kana: kana.form,
      isolatedReading: kana.reading,
      particleReading: note.particleReading,
      role: note.role,
      word: note.word,
      reminder: note.reminder,
      example: material && {
        kana: material.reading,
        romaji: note.exampleReading,
        meaning: material.zh,
        audio: material.audio && learnQuestionId ? `/api/study/audio/${learnQuestionId}?example=particle` : undefined,
      },
    };
  }

  #sokuonFocus(pairId: string | undefined): SokuonFocus | undefined {
    if (!pairId) return undefined;
    const pair = this.#contrastById.get(pairId);
    const lesson = this.#conceptByPair.get(pairId);
    if (!pair || !lesson) return undefined;
    return {
      id: lesson.concept.id,
      title: lesson.body.title,
      paragraphs: lesson.body.paragraphs,
      examples: pair.options.flatMap(({ kana, text, meaning, audio }) =>
        meaning && audio ? [{ kana, text, meaning, audio: `/${audio}` }] : []),
    };
  }

  #audioUrl(step: KanaStep) {
    return this.audioFile(step) ? `/api/study/audio/${step.id}${this.#script === "katakana" ? "?script=katakana" : ""}` : undefined;
  }

  publicQuestion(step: KanaStep) {
    const kana = step.item ? this.#byId.get(step.item) : undefined;
    const prompt = ["learn", "read", "word", "exit"].includes(step.kind) ? step.kana : undefined;
    return {
      id: step.id, kind: step.kind, prompt, options: step.options,
      audio: step.kind === "read" ? undefined : this.#audioUrl(step),
      reading: step.kind === "learn" ? kana?.reading : undefined,
      origin: step.kind === "learn" ? kana?.origin : undefined,
      hint: step.kind === "learn" ? kana?.hint : undefined,
      pairedKana: step.kind === "learn" && kana && this.#script === "katakana" ? toHiragana(kana.form) : undefined,
      meaning: step.meaning,
      readingFocus: step.kind === "learn" && kana ? this.#readingFocus(kana, step.id) : undefined,
      sokuon: step.kind === "learn" ? this.#sokuonFocus(step.sokuonPair) : undefined,
    };
  }

  grade(step: KanaStep, raw: string, user: string, occurredAt: string, responseMs: number) {
    const { kind } = step;
    if (kind === "learn") return { correct: false, feedback: null, evidence: null };
    const correct = gradeKanaAnswer(step.kana, raw, kind === "listen" || kind === "read");
    const record = step.item ? this.#byId.get(step.item) : undefined;
    const lesson = step.sokuonPair ? this.#conceptByPair.get(step.sokuonPair) : undefined;
    const feedback: StudyFeedback = {
      correct, answer: kind === "read" ? record?.reading ?? step.kana : step.kana,
      hint: !correct ? record?.hint ?? lesson?.body.retryHint : undefined,
      audio: this.#audioUrl(step),
      readingFocus: !correct && record ? this.#readingFocus(record) : undefined,
    };
    const evidence = step.item && (kind === "read" || kind === "listen") ? EventSchema.parse({
      user, item: step.item, dim: kind === "read" ? "认读" : "听辨",
      outcome: correct ? "pass" : "fail", evidence: "strong", modality: "typed",
      ts: occurredAt, response_ms: responseMs,
    }) : kind === "contrast" && lesson && correct ? EventSchema.parse({
      user, kind: "concept_read", concept: lesson.concept.id, ts: occurredAt,
    }) : null;
    return { correct, feedback, evidence };
  }

  audioFile(step: KanaStep, example?: "particle") {
    if (example !== "particle") return this.#resolveAudio(step);
    const note = step.kind === "learn" ? this.#particleNotes.get(step.kana) : undefined;
    return note ? this.#particleMaterial(note)?.audio ?? null : null;
  }
}
