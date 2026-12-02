import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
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
export type N5ReadingSegment = Segment & { reading: string | null; conjugation: string | null };

let japaneseTokenizer: Promise<Tokenizer<IpadicFeatures>> | undefined;

function getJapaneseTokenizer() {
  return japaneseTokenizer ??= new Promise<Tokenizer<IpadicFeatures>>((resolveTokenizer, reject) => {
    const require = createRequire(resolve("package.json"));
    const dicPath = resolve(dirname(require.resolve("kuromoji/package.json")), "dict");
    kuromoji.builder({ dicPath }).build((error, built) => {
      if (error) reject(error);
      else resolveTokenizer(built);
    });
  });
}

export async function createN5ReadingSegmenter(catalog: ContentCatalog): Promise<(text: string) => N5ReadingSegment[]> {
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

  const tokenizer = await getJapaneseTokenizer();

  return (text) => tokenizer.tokenize(text).map((token) => {
    const { surface_form: surface, word_position: position, pos } = token;
    const lemma = token.word_type === "KNOWN" && token.basic_form && token.basic_form !== "*"
      ? token.basic_form.normalize("NFKC") : null;
    const reading = token.reading && token.reading !== "*" ? toHiragana(token.reading, { passRomaji: true }) : null;
    const conjugation = token.conjugated_form && token.conjugated_form !== "*" ? token.conjugated_form : null;
    const base = { surface, lemma, position, pos, reading, conjugation, candidateForms: [], candidateIds: [] };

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

export async function createN5Segmenter(catalog: ContentCatalog): Promise<(text: string) => Segment[]> {
  const segment = await createN5ReadingSegmenter(catalog);
  return (text) => segment(text).map(({ reading: _reading, conjugation: _conjugation, ...token }) => token);
}
