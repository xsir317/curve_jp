import { z } from "zod";
import type { ContentCatalog } from "../content/load.ts";
import { regularReadingData } from "../content/regular-reading.ts";
import type { Material } from "../domain/content.ts";

const ProposalSlotSchema = z.strictObject({ name: z.string().min(1).max(32), itemId: z.string().min(1).max(128) });
export const RegularMaterialProposalSchema = z.strictObject({ frameId: z.string().min(1).max(64),
  slots: z.array(ProposalSlotSchema).min(2).max(6) });
export type RegularMaterialProposal = z.infer<typeof RegularMaterialProposalSchema>;

type Selection = readonly z.infer<typeof ProposalSlotSchema>[];
type AllowedChoice = Readonly<{ itemId: string; label: string; incidental: boolean }>;
export type RegularFrameOffer = Readonly<{
  id: string;
  label: string;
  construction: string;
  grammarIds: readonly string[];
  slots: readonly { name: string; choices: readonly AllowedChoice[] }[];
  combinations: readonly Selection[];
}>;
export type RegularMaterialScope = {
  readonly offers: readonly RegularFrameOffer[];
  readonly words: ReadonlyMap<string, ReadingWord>;
};

type Line = { text: string; reading: string };
type Question = { prompt: string; options: { id: string; label: string }[]; answerId: string };
export type RegularMaterial = {
  kind: Material["kind"];
  lines: Line[];
  itemIds: string[];
  incidentalItemIds: string[];
  targetItemIds?: string[];
  comprehension: Question[];
  production: { prompt: string; reference: Pick<Line, "text" | "reading">; itemIds: string[] };
};

export class RegularMaterialScopeError extends Error {}

export type ReadingWord = Readonly<{ itemId: string; text: string; reading: string; label: string }>;
type PickWord = (id: string) => ReadingWord;
type RenderedLine = { line: Line; words: readonly ReadingWord[]; zh: string };
type FrameId = ReturnType<typeof regularReadingData>["frames"][number]["id"];

export function relationshipQuestions(
  [firstRole, firstValue]: readonly [ReadingWord, ReadingWord],
  [secondRole, secondValue]: readonly [ReadingWord, ReadingWord],
  { prompt, link, inverse, inverseLabel = (word) => word.label }: {
    prompt: string; link: string; inverse: (value: ReadingWord) => string; inverseLabel?: (role: ReadingWord) => string;
  }): Question[] {
  const options = [
    { id: firstValue.itemId, label: firstRole.label + link + firstValue.label + "，" + secondRole.label + link + secondValue.label },
    { id: secondValue.itemId, label: firstRole.label + link + secondValue.label + "，" + secondRole.label + link + firstValue.label },
  ].sort((left, right) => left.id.localeCompare(right.id, "ja"));
  const cueIsFirst = options[0].id === firstValue.itemId;
  return [
    { prompt, options, answerId: firstValue.itemId },
    { prompt: inverse(cueIsFirst ? firstValue : secondValue), answerId: (cueIsFirst ? firstRole : secondRole).itemId,
      options: [firstRole, secondRole].map((role) => ({ id: role.itemId, label: inverseLabel(role) }))
        .sort((left, right) => left.id.localeCompare(right.id, "ja")) },
  ];
}

function nominal(thing: ReadingWord, drink: ReadingWord): RenderedLine {
  return { line: { text: thing.text + "は" + drink.text + "です。", reading: thing.reading + "は" + drink.reading + "です。" },
    words: [thing, drink], zh: thing.label + "是" + drink.label };
}

function existence(place: ReadingWord, object: ReadingWord, exist: ReadingWord): RenderedLine {
  return { line: { text: place.text + "に" + object.text + "があります。", reading: place.reading + "に" + object.reading + "があります。" },
    words: [place, object, exist], zh: place.label + "里有" + object.label };
}

function activity(person: ReadingWord, place: ReadingWord, object: ReadingWord, action: ReadingWord,
  writing: string, kana: string): RenderedLine {
  return { line: { text: person.text + "は" + place.text + "で" + object.text + "を" + writing + "。",
    reading: person.reading + "は" + place.reading + "で" + object.reading + "を" + kana + "。" },
    words: [person, place, object, action], zh: person.label + "在" + place.label + action.label + object.label };
}

function travel(person: ReadingWord, destination: ReadingWord, transport: ReadingWord, go: ReadingWord): RenderedLine {
  return { line: { text: person.text + "は" + transport.text + "で" + destination.text + "に行きます。",
    reading: person.reading + "は" + transport.reading + "で" + destination.reading + "にいきます。" },
    words: [person, destination, transport, go], zh: person.label + "坐" + transport.label + "去" + destination.label };
}

function renderFrame(id: FrameId, pick: PickWord, word: PickWord) {
  if (id === "drinks-by-demonstrative") {
    const near = word("w.これ.1");
    const far = word("w.それ.1");
    const nearDrink = pick("nearDrink");
    const farDrink = pick("farDrink");
    return { first: nominal(near, nearDrink), second: nominal(far, farDrink),
      comprehension: relationshipQuestions([near, nearDrink], [far, farDrink], {
        prompt: "哪组指代关系符合短文？", link: "是", inverse: ({ label }) => "说话者用哪个词指「" + label + "」？",
        inverseLabel: ({ text }) => text,
      }) };
  }
  const firstPlace = pick("firstPlace");
  const secondPlace = pick("secondPlace");
  if (id === "objects-at-places") {
    const firstObject = pick("firstObject");
    const secondObject = pick("secondObject");
    const exist = word("w.ある.1");
    return { first: existence(firstPlace, firstObject, exist), second: existence(secondPlace, secondObject, exist),
      comprehension: relationshipQuestions([firstPlace, firstObject], [secondPlace, secondObject], {
        prompt: "哪组地点与物品的关系符合短文？", link: "里有", inverse: ({ label }) => "想拿到「" + label + "」，按短文应该去哪里？",
      }) };
  }
  const firstPerson = pick("firstPerson");
  const secondPerson = pick("secondPerson");
  if (id === "travel-to-places") {
    const train = word("w.電車.1");
    const go = word("w.行く.1");
    return { first: travel(firstPerson, firstPlace, train, go), second: travel(secondPerson, secondPlace, train, go),
      comprehension: relationshipQuestions([firstPerson, firstPlace], [secondPerson, secondPlace], {
        prompt: "哪组出行目的地符合短文？", link: "去", inverse: ({ label }) => "谁要去「" + label + "」？",
      }) };
  }
  const reading = id === "read-at-places";
  const action = word(reading ? "w.読む.1" : "w.食べる.1");
  const firstObject = reading ? word("w.本.1") : pick("firstObject");
  const secondObject = reading ? firstObject : pick("secondObject");
  const writing = reading ? "読みます" : "食べます";
  const kana = reading ? "よみます" : "たべます";
  const verb = reading ? "读书" : "吃饭";
  return { first: activity(firstPerson, firstPlace, firstObject, action, writing, kana),
    second: activity(secondPerson, secondPlace, secondObject, action, writing, kana),
    comprehension: relationshipQuestions([firstPerson, firstPlace], [secondPerson, secondPlace], {
      prompt: "哪组" + verb + "地点符合短文？", link: "在", inverse: ({ label }) => "谁在「" + label + "」" + verb + "？",
    }) };
}

export function buildRegularMaterialScope(catalog: Pick<ContentCatalog, "knowledgePoints">, learner: {
  knownItemIds: ReadonlySet<string>;
  targetItemIds?: ReadonlySet<string>;
}): RegularMaterialScope {
  const allowed = new Set([...learner.knownItemIds, ...(learner.targetItemIds ?? [])]);
  const content = regularReadingData();
  const catalogItems = new Map(catalog.knowledgePoints.filter(({ levels }) => levels.includes("N5")).map((item) => [item.id, item]));
  const words = new Map<string, ReadingWord>();
  for (const [id, { label }] of Object.entries(content.words)) {
    const item = catalogItems.get(id);
    if (item?.type === "word") words.set(id, { itemId: id, text: item.form, reading: item.reading, label });
  }
  const offers = content.frames.flatMap((frame): RegularFrameOffer[] => {
    const { id, label, construction, grammarIds, fixedWords } = frame;
    if (!grammarIds.every((id) => allowed.has(id) && catalogItems.get(id)?.type === "grammar") ||
        !fixedWords.every((id) => words.has(id) && allowed.has(id))) return [];

    const slots = Object.entries(frame.slots).map(([name, ids]) => ({ name, choices: ids.flatMap((itemId) => {
      const word = words.get(itemId);
      const incidental = !allowed.has(itemId);
      return word && (!incidental || name === frame.incidentalSlot) ? [{ itemId, label: word.label, incidental }] : [];
    }) }));
    let combinations: Selection[] = [[]];
    for (const { name, choices } of slots) {
      combinations = combinations.flatMap((selection) => choices.map(({ itemId }) => [...selection, { name, itemId }]));
    }
    combinations = combinations.filter((selection) => frame.distinct.every(([first, second]) =>
      selection.find(({ name }) => name === first)?.itemId !== selection.find(({ name }) => name === second)?.itemId));
    if (!combinations.length) return [];
    const usableSlots = slots.map(({ name, choices }) => ({ name, choices: choices.filter(({ itemId }) =>
      combinations.some((selection) => selection.some((slot) => slot.name === name && slot.itemId === itemId))) }));
    return [{ id, label, construction, grammarIds, slots: usableSlots, combinations }];
  });
  return { offers, words };
}

export function composeRegularMaterial(scope: RegularMaterialScope, proposal: unknown): RegularMaterial {
  const parsed = RegularMaterialProposalSchema.safeParse(proposal);
  if (!parsed.success) throw new RegularMaterialScopeError("材料选项格式无效。");
  const { frameId, slots } = parsed.data;
  const frame = regularReadingData().frames.find(({ id }) => id === frameId);
  const offer = scope.offers.find(({ id }) => id === frameId);
  const byName = new Map(slots.map(({ name, itemId }) => [name, itemId]));
  if (!frame || !offer || byName.size !== slots.length || !offer.combinations.some((allowed) =>
    allowed.length === slots.length && allowed.every(({ name, itemId }) => byName.get(name) === itemId))) {
    throw new RegularMaterialScopeError("材料使用了超出本课范围的词义、句型或搭配。");
  }
  function word(id: string | undefined) {
    const value = id && scope.words.get(id);
    if (!value) throw new RegularMaterialScopeError("句框缺少所需的词义项。");
    return value;
  }
  const { first, second, comprehension } = renderFrame(frame.id, (slot) => word(byName.get(slot)), word);
  const incidentalItemIds = offer.slots.flatMap(({ name, choices }) => choices.filter(({ itemId, incidental }) =>
    incidental && itemId === byName.get(name)).map(({ itemId }) => itemId));
  return {
    kind: "passage", lines: [first.line, second.line],
    itemIds: [...new Set([...frame.grammarIds, ...first.words.map(({ itemId }) => itemId),
      ...second.words.map(({ itemId }) => itemId)])],
    incidentalItemIds, comprehension,
    production: { prompt: "用日语的礼貌写法表达「" + first.zh + "」。", reference: first.line,
      itemIds: [...new Set([...frame.grammarIds, ...first.words.map(({ itemId }) => itemId)])],
    },
  };
}
