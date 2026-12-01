import { z } from "zod";
import type { ContentCatalog } from "../content/load.ts";
import { isLegacyKanaAudioFilename, legacyKanaAudioPath, unversionedKanaAudioPath } from "../content/release-scope.ts";

export const KanaAudioRefSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("kana"), itemId: z.string().min(1) }),
  z.strictObject({ kind: z.literal("contrast"), pairId: z.string().min(1), optionKana: z.string().min(1) }),
]);

export type KanaAudioRef = z.infer<typeof KanaAudioRefSchema>;

type AudioStep = {
  kind: string;
  item?: string;
  audioRef?: KanaAudioRef;
  asset?: string;
  trialAsset?: string;
};

type LegacyAudioFields = { asset: string; trialAsset?: string };
type AudioCatalog = Pick<ContentCatalog, "knowledgePoints" | "kanaDiscrimination">;

function isKanaAudioFile(file: string | undefined): file is string {
  return typeof file === "string" && /^audio\/kana\/[a-z0-9._-]+\.mp3$/u.test(file);
}

function publishedFile(file: string | undefined) {
  if (!isKanaAudioFile(file)) return null;
  const legacy = legacyKanaAudioPath(file);
  return isLegacyKanaAudioFilename(legacy.slice("audio/kana/".length)) ? legacy : null;
}

export class KanaAudio {
  readonly #items: ReadonlyMap<string, string>;
  readonly #pairs: ReadonlyMap<string, AudioCatalog["kanaDiscrimination"][number]>;
  readonly #contrastByLegacyFile: ReadonlyMap<string, string>;

  constructor(catalog: AudioCatalog) {
    this.#items = new Map(catalog.knowledgePoints.flatMap((item) =>
      item.type === "kana" && isKanaAudioFile(item.audio) ? [[item.id, item.audio] as const] : []));
    this.#pairs = new Map(catalog.kanaDiscrimination.map((pair) => [pair.id, pair]));
    this.#contrastByLegacyFile = new Map(catalog.kanaDiscrimination.flatMap(({ options }) =>
      options.flatMap(({ audio }) => isKanaAudioFile(audio) ? [[legacyKanaAudioPath(audio), audio] as const] : [])));
  }

  #catalogFile(ref: KanaAudioRef) {
    if (ref.kind === "kana") return this.#items.get(ref.itemId);
    const file = this.#pairs.get(ref.pairId)?.options.find(({ kana }) => kana === ref.optionKana)?.audio;
    return isKanaAudioFile(file) ? file : undefined;
  }

  file(step: AudioStep, trial: boolean) {
    const current = step.audioRef && this.#catalogFile(step.audioRef);
    if (current) return trial ? current : publishedFile(current);
    if (!trial) return publishedFile(step.asset);

    const saved = step.trialAsset ?? step.asset;
    if (!isKanaAudioFile(saved)) return null;
    const legacy = legacyKanaAudioPath(saved);
    if (step.kind === "contrast" && !step.item) return this.#contrastByLegacyFile.get(legacy) ?? saved;
    const itemFile = step.item ? this.#items.get(step.item) : undefined;
    return itemFile && legacyKanaAudioPath(itemFile) === legacy ? itemFile : saved;
  }

  rollbackFields(ref: KanaAudioRef): LegacyAudioFields | null {
    const file = this.#catalogFile(ref);
    if (!file) return null;
    const asset = legacyKanaAudioPath(file);
    const trialAsset = unversionedKanaAudioPath(file);
    return asset === trialAsset ? { asset } : { asset, trialAsset };
  }
}
