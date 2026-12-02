import { z } from "zod";
import type { ContentCatalog } from "../content/load.ts";
import { createN5ReadingSegmenter, type N5ReadingSegment } from "../content/n5-segmentation.ts";
import { regularReadingData, regularReadingGrammar, type ReadingRole } from "../content/regular-reading.ts";
import { relationshipQuestions, RegularMaterialScopeError, type ReadingWord, type RegularMaterial } from "./regular-material-scope.ts";

export const RegularWritingSchema = z.strictObject({ lines: z.array(z.string().min(1).max(100)).min(2).max(3) });
type RegularWriting = z.infer<typeof RegularWritingSchema>;

type SentenceForm = keyof typeof regularReadingGrammar;
type AnalyzedLine = {
  form: SentenceForm; role: ReadingWord; value: ReadingWord; words: ReadingWord[]; zh: string;
  incidental?: string; line: RegularMaterial["lines"][number];
};

type Segment = Awaited<ReturnType<typeof createN5ReadingSegmenter>>;
const segmenters = new WeakMap<ContentCatalog, Promise<Segment>>();
const supportedCharacters = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー々]+。$/u;
const quantityLimit = 1;

function languageError(message: string) {
  return new RegularMaterialScopeError(message);
}

function parseLine(text: string, tokens: N5ReadingSegment[], words: ReadonlyMap<string, ReadingWord>,
  allowed: ReadonlySet<string>, mayUseIncidental: boolean): AnalyzedLine {
  if (!supportedCharacters.test(text) || tokens.map(({ surface }) => surface).join("") !== text || tokens.at(-1)?.surface !== "。") {
    throw languageError("正文每行须是一个以「。」结束的完整日语句子。");
  }
  const body = tokens.slice(0, -1);
  const data = regularReadingData().words;
  let incidental: string | undefined;

  function word(index: number, role: ReadingRole, optionalObject = false) {
    const token = body[index];
    const verb = role === "action" || role === "exist" || role === "go";
    if (token.pos !== (verb ? "動詞" : "名詞") || !token.reading || (verb && token.conjugation !== "連用形")) {
      throw languageError("无法确认词或活用「" + token.surface + "」的用法。");
    }
    const candidates = token.candidateIds.flatMap((id) => {
      const entry = words.get(id);
      return entry && data[id].roles.includes(role) && (verb || entry.reading === token.reading) ? [entry] : [];
    });
    if (candidates.length !== 1) throw languageError("无法确认词「" + token.surface + "」的义项和用法。");
    const result = candidates[0];
    if (!allowed.has(result.itemId)) {
      if (!optionalObject || !mayUseIncidental || !data[result.itemId].incidental) {
        throw languageError("词「" + token.surface + "」超出本节范围。");
      }
      incidental = result.itemId;
    }
    return result;
  }

  function is(index: number, surface: string, pos = "助詞") {
    return body[index]?.surface === surface && body[index].pos === pos;
  }

  function finish(form: SentenceForm, role: ReadingWord, value: ReadingWord, used: ReadingWord[], zh: string): AnalyzedLine {
    const missing = regularReadingGrammar[form].filter((id) => !allowed.has(id));
    if (missing.length) throw languageError("语法用法超出本节范围「" + missing.join("、") + "」。");
    const kana = body.map((token) => token.pos === "助詞" || token.pos === "助動詞" ? token.surface : token.reading);
    if (kana.some((part) => !part)) throw languageError("无法确认整句读音。");
    return { form, role, value, words: used, zh, incidental, line: { text, reading: kana.join("") + "。" } };
  }

  if (body.length === 4 && is(1, "は") && is(3, "です", "助動詞")) {
    const subject = word(0, "demonstrative");
    const object = word(2, "thing");
    return finish("nominal", subject, object, [subject, object], subject.label + "是" + object.label);
  }
  if (body.length === 6 && is(1, "に") && is(3, "が") && is(5, "ます", "助動詞")) {
    const place = word(0, "place");
    const object = word(2, "thing");
    const exists = word(4, "exist");
    return finish("existence", place, object, [place, object, exists], place.label + "里有" + object.label);
  }
  const placeFirst = is(3, "で") && is(5, "を");
  if (body.length === 8 && is(1, "は") && (placeFirst || (is(3, "を") && is(5, "で"))) && is(7, "ます", "助動詞")) {
    const person = word(0, "person");
    const place = word(placeFirst ? 2 : 4, "place");
    const action = word(6, "action");
    const object = word(placeFirst ? 4 : 2, data[action.itemId].takes!, true);
    return finish("activity", person, place, [person, place, object, action], person.label + "在" + place.label + action.label + object.label);
  }
  const transportFirst = is(3, "で") && is(5, "に");
  if (body.length === 8 && is(1, "は") && (transportFirst || (is(3, "に") && is(5, "で"))) && is(7, "ます", "助動詞")) {
    const person = word(0, "person");
    const transport = word(transportFirst ? 2 : 4, "transport");
    const destination = word(transportFirst ? 4 : 2, "place");
    const go = word(6, "go");
    return finish("travel", person, destination, [person, destination, transport, go], person.label + "坐" + transport.label + "去" + destination.label);
  }
  throw languageError("无法确认整句语法。仅支持使用指定用法的名词判断、存在、及物动作和出行句。");
}

function relationPair(lines: readonly AnalyzedLine[]) {
  for (const left of lines) {
    const group = lines.filter(({ form }) => form === left.form);
    if (group.filter(({ role, value }) => role.itemId === left.role.itemId || value.itemId === left.value.itemId).length !== 1) continue;
    const right = group.find((candidate) => candidate !== left && group.filter(({ role, value }) =>
      role.itemId === candidate.role.itemId || value.itemId === candidate.value.itemId).length === 1);
    if (right) return [left, right] as const;
  }
  throw languageError("至少两句须形成清楚、可区分的人物地点、物品地点或指代关系，避免重复指向。");
}

export async function validateRegularWriting(catalog: ContentCatalog, words: ReadonlyMap<string, ReadingWord>,
  allowed: ReadonlySet<string>, targetItemIds: ReadonlySet<string>, writing: RegularWriting): Promise<RegularMaterial> {
  let pending = segmenters.get(catalog);
  if (!pending) {
    pending = createN5ReadingSegmenter(catalog);
    segmenters.set(catalog, pending);
  }
  const segment = await pending;
  const analyzed = writing.lines.map((text, index) => {
    try {
      return parseLine(text, segment(text), words, allowed, index > 0);
    } catch (error) {
      if (!(error instanceof RegularMaterialScopeError)) throw error;
      throw languageError(error.message + " 第" + (index + 1) + "句「" + text + "」");
    }
  });
  const incidentalItemIds = analyzed.flatMap(({ incidental }) => incidental ? [incidental] : []);
  if (incidentalItemIds.length > quantityLimit) throw languageError("全篇最多出现一个不影响理解的附带宾语生词。");
  const itemsInLine = ({ form, words }: AnalyzedLine) => [...regularReadingGrammar[form], ...words.map(({ itemId }) => itemId)];
  const itemIds = [...new Set(analyzed.flatMap(itemsInLine))];
  if (targetItemIds.size && !itemIds.some((id) => targetItemIds.has(id))) throw languageError("正文缺少指定的当课目标知识点。");

  const [left, right] = relationPair(analyzed);
  const link = { activity: "在", existence: "里有", nominal: "是", travel: "去" }[left.form];
  const inverse = ({ label }: ReadingWord) => ({ activity: "谁在「" + label + "」活动？",
    existence: "短文里哪个地方有「" + label + "」？", nominal: "说话者用哪个词指「" + label + "」？", travel: "谁要去「" + label + "」？" })[left.form];
  const comprehension = relationshipQuestions([left.role, left.value], [right.role, right.value], {
    prompt: "哪组对应关系符合短文？", link, inverse,
    inverseLabel: (role) => left.form === "nominal" ? role.text : role.label,
  });
  const first = analyzed[0];
  return { kind: "passage", lines: analyzed.map(({ line }) => line), itemIds, incidentalItemIds,
    comprehension, production: { prompt: "用日语的礼貌写法表达「" + first.zh + "」。", reference: first.line, itemIds: itemsInLine(first) } };
}

export function allowedWritingGrammar(catalog: ContentCatalog, allowed: ReadonlySet<string>) {
  const grammar = new Map(catalog.knowledgePoints.flatMap((item) => item.type === "grammar" && item.levels.includes("N5")
    ? [[item.id, item.pattern] as const] : []));
  return [...new Set(Object.values(regularReadingGrammar).flat())].filter((id) => allowed.has(id) && grammar.has(id))
    .map((id) => ({ id, pattern: grammar.get(id) }));
}
