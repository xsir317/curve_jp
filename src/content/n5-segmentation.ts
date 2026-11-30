import { fileURLToPath } from "node:url";
import kuromoji, { type IpadicFeatures, type Tokenizer } from "kuromoji";
import { toHiragana } from "wanakana";
import type { ContentCatalog } from "./load.ts";

export type SegmentStatus = "listed" | "reading" | "outside" | "unknown" | "function" | "punctuation";

type Segment = {
  surface: string;
  lemma: string | null;
  position: number;
  pos: string;
  status: SegmentStatus;
  candidateForms: string[];
  candidateIds: string[];
};

const kanaOnly = /^[ぁ-ゖァ-ヺー]+$/u;

export async function createN5Segmenter(catalog: ContentCatalog): Promise<(text: string) => Segment[]> {
  const idsByForm = new Map<string, Set<string>>();
  const formsByReading = new Map<string, Set<string>>();

  function indexWord(form: string, readings: readonly string[], id?: string) {
    const spelling = form.normalize("NFKC");
    const ids = idsByForm.get(spelling) ?? new Set<string>();
    if (id) ids.add(id);
    idsByForm.set(spelling, ids);
    for (const reading of readings) {
      const kana = toHiragana(reading.normalize("NFKC"), { passRomaji: true });
      const forms = formsByReading.get(kana) ?? new Set<string>();
      forms.add(spelling);
      formsByReading.set(kana, forms);
    }
  }

  for (const { form, readings, levels } of catalog.vocabularySkeleton) {
    if (levels.includes("N5")) indexWord(form, readings);
  }
  for (const item of catalog.knowledgePoints) {
    if (item.type === "word" && item.levels.includes("N5")) indexWord(item.form, [item.reading], item.id);
  }

  const packageUrl = import.meta.resolve("kuromoji/package.json");
  const dicPath = fileURLToPath(new URL("./dict/", packageUrl));
  const tokenizer = await new Promise<Tokenizer<IpadicFeatures>>((resolve, reject) => {
    kuromoji.builder({ dicPath }).build((error, built) => {
      if (error) reject(error);
      else resolve(built);
    });
  });

  return (text) => tokenizer.tokenize(text).map((token) => {
    const { surface_form: surface, word_position: position, pos } = token;
    const lemma = token.word_type === "KNOWN" && token.basic_form && token.basic_form !== "*"
      ? token.basic_form.normalize("NFKC") : null;
    const base = { surface, lemma, position, pos, candidateForms: [], candidateIds: [] };

    if (/^[\p{P}\s]+$/u.test(surface) || (lemma && pos === "記号")) return { ...base, status: "punctuation" };
    if (!lemma) return { ...base, status: "unknown" };
    if (pos === "助詞" || pos === "助動詞") return { ...base, status: "function" };

    const exactIds = idsByForm.get(lemma);
    if (exactIds) return { ...base, status: "listed", candidateForms: [lemma], candidateIds: [...exactIds].toSorted() };

    const forms = kanaOnly.test(lemma) ? formsByReading.get(toHiragana(lemma, { passRomaji: true })) : undefined;
    if (!forms) return { ...base, status: "outside" };

    const candidateForms = [...forms].toSorted();
    const candidateIds = [...new Set(candidateForms.flatMap((form) => [...(idsByForm.get(form) ?? [])]))].toSorted();
    return { ...base, status: "reading", candidateForms, candidateIds };
  });
}
