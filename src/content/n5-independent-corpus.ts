import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { z } from "zod";
import { NonBlankText } from "../domain/fields.ts";
import type { createN5Segmenter } from "./n5-segmentation.ts";

const corpusPath = ".local/ja_gsd-ud-test.conllu";
const corpusDigest = "5f50ee6ed45c7ebda3787e593eaf5e9a225f25e53f6b4b32df778031862c843f";
const Scope = z.enum(["in", "out"]);
const AnnotationSchema = z.strictObject({
  id: z.string().regex(/^test-s\d+$/u),
  words: z.array(z.strictObject({ surface: NonBlankText, position: z.number().int().positive(), scope: Scope })),
  grammar: z.array(z.strictObject({ surface: NonBlankText, usage: NonBlankText, scope: Scope })),
});

type Annotation = z.infer<typeof AnnotationSchema>;
type ReferenceToken = { surface: string; lemma: string; upos: string };
type Sample = Annotation & { text: string; tokens: ReferenceToken[] };
type Segment = Awaited<ReturnType<typeof createN5Segmenter>>;

export function selectIndependentSentences(source: string, annotations: readonly Annotation[]): Sample[] {
  const byId = new Map(annotations.map((row) => [row.id, row]));
  if (byId.size !== annotations.length) throw new Error("独立语料标注有重复编号");
  const samples = source.split(/\r?\n\r?\n/u).flatMap((block) => {
    const lines = block.split(/\r?\n/u);
    const id = lines.find((line) => line.startsWith("# sent_id = "))?.slice("# sent_id = ".length);
    const annotation = id ? byId.get(id) : undefined;
    if (!annotation) return [];
    const text = lines.find((line) => line.startsWith("# text = "))?.slice("# text = ".length);
    const tokens = lines.filter((line) => /^\d+\t/u.test(line)).map((line) => {
      const [, surface, lemma, upos] = line.split("\t");
      return { surface, lemma, upos };
    });
    if (!text || tokens.map(({ surface }) => surface).join("") !== text) {
      throw new Error(`${id} 的 UD 表层词与原句不一致`);
    }
    if (annotation.words.some(({ surface, position }) => !text.startsWith(surface, position - 1))) {
      throw new Error(`${id} 的词汇标注位置与原句不一致`);
    }
    if (annotation.grammar.some(({ surface }) => !text.includes(surface))) {
      throw new Error(`${id} 的语法标注与原句不一致`);
    }
    byId.delete(annotation.id);
    return [{ ...annotation, text, tokens }];
  });
  if (byId.size) throw new Error(`缺少独立语料 ${[...byId.keys()].join("、")}`);
  return samples;
}

export function loadIndependentCorpus(): Sample[] {
  let source: Buffer;
  try {
    source = readFileSync(corpusPath);
  } catch (cause) {
    throw new Error(`无法读取 ${corpusPath}，下载步骤见 docs/content.md 的「N5 独立语料实测」`, { cause });
  }
  if (createHash("sha256").update(source).digest("hex") !== corpusDigest) {
    throw new Error(`${corpusPath} 的 SHA-256 不符合 UD Japanese-GSD r2.18 测试集`);
  }
  const file = new URL("../../tools/fixtures/n5-independent-segmentation.json", import.meta.url);
  const annotations = z.array(AnnotationSchema).min(1).parse(JSON.parse(readFileSync(file, "utf8")));
  return selectIndependentSentences(source.toString("utf8"), annotations);
}

export function evaluateIndependentCorpus(corpus: readonly Sample[], segment: Segment) {
  const summary = {
    sentences: corpus.length,
    alignment: { reference: 0, surface: 0, lemma: 0 },
    lexical: { in: { listed: 0, outside: 0, unresolved: 0 }, out: { listed: 0, outside: 0, unresolved: 0 } },
    grammar: { in: 0, out: 0 },
  };
  const samples = corpus.map(({ id, text, tokens: reference, words, grammar }) => {
    const tokens = segment(text);
    const tokenByPosition = new Map(tokens.map((token) => [token.position, token]));
    let nextPosition = 1;
    const alignment = reference.flatMap(({ surface, lemma, upos }) => {
      const position = nextPosition;
      nextPosition += surface.length;
      if (upos === "PUNCT") return [];
      const token = tokenByPosition.get(position);
      const surfaceMatch = token?.surface === surface;
      const lemmaMatch = surfaceMatch && token?.lemma === lemma.normalize("NFKC");
      summary.alignment.reference++;
      if (surfaceMatch) summary.alignment.surface++;
      if (lemmaMatch) summary.alignment.lemma++;
      return [{ position, surface, lemma, surfaceMatch, lemmaMatch }];
    });
    const lexical = words.map((word) => {
      const token = tokenByPosition.get(word.position);
      const observed = token?.surface === word.surface ? token.status : "unmatched";
      const result = observed === "listed" || observed === "outside" ? observed : "unresolved";
      summary.lexical[word.scope][result]++;
      return { ...word, observed };
    });
    for (const { scope } of grammar) summary.grammar[scope]++;
    return { id, text, alignment, lexical, grammar, tokens };
  });
  return { summary, samples };
}
