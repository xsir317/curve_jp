import { randomInt, randomUUID } from "node:crypto";
import type { KanaReadingFocus, SokuonFocus, StudyFeedback } from "../app/study-types.ts";
import type { ContentCatalog } from "../content/load.ts";
import { isLegacyKanaAudioFilename, legacyKanaAudioPath, releasedKanaAudioPath, trialContentEnabled, unversionedKanaAudioPath } from "../content/release-scope.ts";
import type { KanaDiscrimination } from "../domain/content.ts";
import { EventSchema, type LearnerEvent } from "../domain/learner.ts";
import { gradeKanaAnswer, planKanaDay, type KanaDailyPlan, type KanaItem, type KanaMastery } from "./kana-study.ts";

export type KanaStep = {
  id: string;
  kind: "learn" | "read" | "listen" | "contrast" | "word" | "exit";
  kana: string;
  item?: string;
  asset?: string;
  trialAsset?: string;
  options?: string[];
  sokuonPair?: string;
  due?: boolean;
  retry?: boolean;
};

type KanaParticleNote = Pick<KanaReadingFocus, "particleReading" | "role" | "word" | "reminder"> & {
  exampleId: string;
  exampleReading: string;
};

const kanaParticleNotes: ReadonlyMap<string, KanaParticleNote> = new Map([
  ["は", {
    particleReading: "wa",
    role: "助词「は」提示话题，相当于「说到……」。",
    word: { kana: "はな", romaji: "hana", meaning: "花" },
    exampleId: "s.n5.w.001",
    exampleReading: "watashi wa gakusei desu",
    reminder: "「こんにちは」「こんばんは」结尾的「は」也读 wa。",
  }],
  ["へ", {
    particleReading: "e",
    role: "助词「へ」表示移动的方向，相当于「朝……」。",
    word: { kana: "へや", romaji: "heya", meaning: "房间" },
    exampleId: "s.n5.w.005",
    exampleReading: "tomodachi to gakkou e ikimasu",
  }],
]);

const sokuonConcept = "c.促音";
const practicePairSeconds = 24;
const exitQuestionCount = 20;
const exitPassCount = 18;
const sokuonMeanings: ReadonlyMap<string, readonly [string, string]> = new Map([
  ["kd.gemination.01", ["坡道", "作家"]],
  ["kd.gemination.02", ["声音", "丈夫"]],
  ["kd.gemination.03", ["前面", "刚才"]],
  ["kd.gemination.04", ["穿上（着る的て形）", "邮票"]],
  ["kd.gemination.05", ["鱿鱼", "一家人"]],
]);

function canUseContrast({ options }: KanaDiscrimination, available: ReadonlySet<string>) {
  return options.every(({ kana, audio }) => audio && [...kana].every((char) => char === "っ" || available.has(char)));
}

function audioUrl(step: KanaStep) {
  return step.asset ? `/api/study/audio/${step.id}` : undefined;
}

function kanaStepAudio(trialPath: string | undefined): Pick<KanaStep, "asset" | "trialAsset"> {
  if (!trialPath) return {};
  const asset = legacyKanaAudioPath(trialPath);
  const trialAsset = unversionedKanaAudioPath(trialPath);
  return asset === trialAsset ? { asset } : { asset, trialAsset };
}

export function didPassKanaExit(exit: { total: number; correct: number } | undefined) {
  return exit?.total === exitQuestionCount && exit.correct >= exitPassCount;
}

export class KanaLesson {
  readonly hiragana: readonly KanaItem[];
  readonly #catalog: ContentCatalog;
  readonly #byId: Map<string, KanaItem>;
  readonly #contrastAudioByLegacyPath: ReadonlyMap<string, string>;

  constructor(catalog: ContentCatalog) {
    this.#catalog = catalog;
    this.hiragana = catalog.knowledgePoints.filter((item) => item.type === "kana")
      .filter(({ form }) => /^[ぁ-ゖ]$/u.test(form));
    this.#byId = new Map(this.hiragana.map((item) => [item.id, item]));
    const contrastOptions = catalog.kanaDiscrimination.flatMap(({ options }) => options);
    this.#contrastAudioByLegacyPath = new Map(contrastOptions
      .flatMap(({ audio }) => audio ? [[legacyKanaAudioPath(audio), audio] as const] : []));
  }

  hasKana(id: string) {
    return this.#byId.has(id);
  }

  #plan(day: string, now: Date, minutes: number, mastery: KanaMastery[]) {
    const input = { date: day, now, budgetMinutes: minutes, kana: this.hiragana, mastery };
    const full = planKanaDay(input);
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
    if (!trialContentEnabled() || events.some((event) =>
      "kind" in event && event.kind === "concept_read" && event.concept === sokuonConcept)) return normal;

    const choosePair = (kana: ReadonlySet<string>) => this.#catalog.kanaDiscrimination.find((pair) =>
      pair.contrast === "gemination" && sokuonMeanings.has(pair.id) && canUseContrast(pair, kana));
    const sokuon = choosePair(available);
    if (!sokuon) return normal;
    if (minutes * 60 - plan.estimatedSeconds >= practicePairSeconds) return { plan, available, sokuon };

    // Reserve time even in a one-minute lesson when the pair is already familiar.
    const shorter = planKanaDay({ date: day, now, budgetMinutes: minutes - practicePairSeconds / 60, kana: this.hiragana, mastery });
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

  dailySteps(day: string, now: Date, minutes: number, mastery: KanaMastery[],
    events: LearnerEvent[], reviewOnly: boolean): KanaStep[] {
    const { plan, available, sokuon } = reviewOnly
      ? { plan: planKanaDay({ date: day, now, budgetMinutes: minutes, kana: this.hiragana, mastery }), available: new Set<string>(), sokuon: undefined }
      : this.dailyPlan(day, now, minutes, mastery, events);
    const entries = reviewOnly ? plan.steps.filter(({ kind }) => kind === "review") : plan.steps;
    const steps: KanaStep[] = entries.map((entry) => {
      const item = this.#byId.get(entry.item);
      if (!item) throw new Error(`缺少假名知识点 ${entry.item}`);
      return {
        id: randomUUID(), item: item.id, kana: item.form, ...kanaStepAudio(item.audio),
        kind: entry.kind === "learn" ? "learn" : entry.dim === "认读" ? "read" : "listen", due: entry.kind === "review",
      };
    });
    const practiceSeconds = minutes * 60 - plan.estimatedSeconds;
    if (reviewOnly || (!sokuon && (!steps.length || practiceSeconds < 12))) return steps;

    const contrasts = !sokuon && practiceSeconds >= practicePairSeconds
      ? this.#catalog.kanaDiscrimination.filter((pair) => canUseContrast(pair, available)) : [];
    const options = sokuon?.options ?? (contrasts.length ? contrasts[randomInt(contrasts.length)].options : undefined);
    if (sokuon) {
      steps.push({ id: randomUUID(), kind: "learn", kana: "っ", sokuonPair: sokuon.id });
    } else {
      const words = this.#words(available).filter(word => !options?.some(({ kana }) => kana === word));
      if (words.length) steps.push({ id: randomUUID(), kind: "word", kana: words[randomInt(words.length)] });
    }
    if (options) {
      const target = options[randomInt(options.length)];
      steps.push({
        id: randomUUID(), kind: "contrast", kana: target.kana, ...kanaStepAudio(target.audio),
        options: options.map(({ kana }) => kana), sokuonPair: sokuon?.id,
      });
    }
    return steps;
  }

  exitSteps(): KanaStep[] | null {
    const words = this.#words(new Set(this.hiragana.map(({ form }) => form)));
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
    if (!trialContentEnabled()) return undefined;
    const note = kanaParticleNotes.get(kana.form);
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
    if (!pairId || !trialContentEnabled()) return undefined;
    const pair = this.#catalog.kanaDiscrimination.find(({ id }) => id === pairId);
    const meanings = sokuonMeanings.get(pairId);
    if (!pair || !meanings) return undefined;
    return {
      id: sokuonConcept,
      examples: pair.options.flatMap(({ kana, text, audio }, index) =>
        audio ? [{ kana, text, meaning: meanings[index], audio: releasedKanaAudioPath(`/${audio}`) }] : []),
    };
  }

  publicQuestion(step: KanaStep) {
    const kana = step.item ? this.#byId.get(step.item) : undefined;
    const prompt = ["learn", "read", "word", "exit"].includes(step.kind) ? step.kana : undefined;
    return {
      id: step.id, kind: step.kind, prompt, options: step.options,
      audio: step.kind === "read" ? undefined : audioUrl(step),
      reading: step.kind === "learn" ? kana?.reading : undefined,
      origin: step.kind === "learn" ? kana?.origin : undefined,
      hint: step.kind === "learn" ? kana?.hint : undefined,
      readingFocus: step.kind === "learn" && kana ? this.#readingFocus(kana, step.id) : undefined,
      sokuon: step.kind === "learn" ? this.#sokuonFocus(step.sokuonPair) : undefined,
    };
  }

  grade(step: KanaStep, raw: string, user: string, occurredAt: string, responseMs: number) {
    const { kind } = step;
    if (kind === "learn") return { correct: false, feedback: null, evidence: null };
    const correct = gradeKanaAnswer(step.kana, raw, kind === "listen" || kind === "read");
    const record = step.item ? this.#byId.get(step.item) : undefined;
    const feedback: StudyFeedback = {
      correct, answer: kind === "read" ? record?.reading ?? step.kana : step.kana,
      hint: !correct ? record?.hint ?? (step.sokuonPair ? "再听一次，有小「っ」的一侧多一拍。" : undefined) : undefined,
      audio: audioUrl(step),
      readingFocus: !correct && record ? this.#readingFocus(record) : undefined,
    };
    const evidence = step.item && (kind === "read" || kind === "listen") ? EventSchema.parse({
      user, item: step.item, dim: kind === "read" ? "认读" : "听辨",
      outcome: correct ? "pass" : "fail", evidence: "strong", modality: "typed",
      ts: occurredAt, response_ms: responseMs,
    }) : kind === "contrast" && step.sokuonPair && correct && trialContentEnabled() ? EventSchema.parse({
      user, kind: "concept_read", concept: sokuonConcept, ts: occurredAt,
    }) : null;
    return { correct, feedback, evidence };
  }

  audioFile(step: KanaStep, example?: "particle") {
    if (example !== "particle") {
      if (trialContentEnabled()) {
        const saved = step.trialAsset ?? step.asset;
        if (!saved) return null;
        const legacy = legacyKanaAudioPath(saved);
        if (step.kind === "contrast" && !step.item) return this.#contrastAudioByLegacyPath.get(legacy) ?? saved;
        const current = step.item ? this.#byId.get(step.item)?.audio : undefined;
        return current && legacyKanaAudioPath(current) === legacy ? current : saved;
      }
      const legacy = step.asset && legacyKanaAudioPath(step.asset);
      const prefix = "audio/kana/";
      return legacy?.startsWith(prefix) && isLegacyKanaAudioFilename(legacy.slice(prefix.length)) ? legacy : null;
    }
    if (!trialContentEnabled()) return null;
    const note = step.kind === "learn" ? kanaParticleNotes.get(step.kana) : undefined;
    return note ? this.#particleMaterial(note)?.audio ?? null : null;
  }
}
