import { z } from "zod";
import type { ContentCatalog } from "../content/load.ts";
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
export type RegularMaterialScope = { readonly offers: readonly RegularFrameOffer[] };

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

type Word = Readonly<{ itemId: string; text: string; reading: string; label: string }>;
const word = (itemId: string, text: string, reading: string, label: string): Word => ({ itemId, text, reading, label });
const near = word("w.これ.1", "これ", "これ", "这个");
const far = word("w.それ.1", "それ", "それ", "那个");
const water = word("w.水.1", "水", "みず", "水");
const tea = word("w.お茶.1", "お茶", "おちゃ", "茶");
const book = word("w.本.1", "本", "ほん", "书");
const room = word("w.部屋.1", "部屋", "へや", "房间");
const library = word("w.図書館.1", "図書館", "としょかん", "图书馆");
const home = word("w.家.1", "家", "いえ", "家");
const exist = word("w.ある.1", "ある", "ある", "有");
const self = word("w.私.1", "私", "わたし", "我");
const student = word("w.学生.1", "学生", "がくせい", "学生");
const friend = word("w.友達.1", "友達", "ともだち", "朋友");
const read = word("w.読む.1", "読む", "よむ", "读");
const eat = word("w.食べる.1", "食べる", "たべる", "吃");
const fish = word("w.魚.1", "魚", "さかな", "鱼");
const meat = word("w.肉.1", "肉", "にく", "肉");
const vegetables = word("w.野菜.1", "野菜", "やさい", "蔬菜");

type Slot = { name: string; words: readonly Word[]; mayBeIncidental?: boolean };
type PickWord = (name: string) => Word;
type RenderedLine = { line: Line; words: readonly Word[]; zh: string };
type Frame = {
  id: string;
  label: string;
  construction: string;
  grammarIds: readonly string[];
  fixedWords: readonly Word[];
  slots: readonly Slot[];
  permits: (pick: PickWord) => boolean;
  render: (pick: PickWord) => { first: RenderedLine; second: RenderedLine; comprehension: Question[] };
};

function relationshipQuestions([firstRole, firstValue]: readonly [Word, Word], [secondRole, secondValue]: readonly [Word, Word],
  { prompt, link, inverse, inverseLabel = (word) => word.label }: {
    prompt: string; link: string; inverse: (value: Word) => string; inverseLabel?: (role: Word) => string;
  }): Question[] {
  const options = [
    { id: firstValue.itemId, label: `${firstRole.label}${link}${firstValue.label}，${secondRole.label}${link}${secondValue.label}` },
    { id: secondValue.itemId, label: `${firstRole.label}${link}${secondValue.label}，${secondRole.label}${link}${firstValue.label}` },
  ].sort((left, right) => left.id.localeCompare(right.id, "ja"));
  const cueIsFirst = options[0].id === firstValue.itemId;
  return [
    { prompt, options, answerId: firstValue.itemId },
    { prompt: inverse(cueIsFirst ? firstValue : secondValue), answerId: (cueIsFirst ? firstRole : secondRole).itemId,
      options: [firstRole, secondRole].map((role) => ({ id: role.itemId, label: inverseLabel(role) }))
        .sort((left, right) => left.id.localeCompare(right.id, "ja")) },
  ];
}

function nominal(thing: Word, drink: Word): RenderedLine {
  return { line: { text: `${thing.text}は${drink.text}です。`, reading: `${thing.reading}は${drink.reading}です。` },
    words: [thing, drink], zh: `${thing.label}是${drink.label}` };
}

function existence(place: Word, object: Word): RenderedLine {
  return { line: { text: `${place.text}に${object.text}があります。`, reading: `${place.reading}に${object.reading}があります。` },
    words: [place, object, exist], zh: `${place.label}里有${object.label}` };
}

function activity(person: Word, place: Word, object: Word, action: Word, writing: string, kana: string): RenderedLine {
  return { line: { text: `${person.text}は${place.text}で${object.text}を${writing}。`,
    reading: `${person.reading}は${place.reading}で${object.reading}を${kana}。` },
    words: [person, place, object, action], zh: `${person.label}在${place.label}${action.label}${object.label}` };
}

const activityGrammar = ["g.は.主題", "g.で.場所", "g.を.対象", "g.ます.1"];

// The first two constructions follow the starter dialogues and substitution prompts.
// The other two follow the fixed N5 readings 「図書館で本を読みます」「家で魚を食べます」.
const frames: readonly Frame[] = [
  {
    id: "drinks-by-demonstrative", label: "确认两种饮品", construction: "これ／それ ＋ は ＋ 饮品 ＋ です。",
    grammarIds: ["g.は.主題", "g.です.名詞"], fixedWords: [near, far],
    slots: [{ name: "nearDrink", words: [water, tea] }, { name: "farDrink", words: [water, tea] }],
    permits: (pick) => pick("nearDrink") !== pick("farDrink"),
    render: (pick) => {
      const nearDrink = pick("nearDrink");
      const farDrink = pick("farDrink");
      return { first: nominal(near, nearDrink), second: nominal(far, farDrink),
        comprehension: relationshipQuestions([near, nearDrink], [far, farDrink], {
          prompt: "哪组指代关系符合短文？", link: "是", inverse: ({ label }) => `说话者用哪个词指「${label}」？`,
          inverseLabel: ({ text }) => text,
        }) };
    },
  },
  {
    id: "objects-at-places", label: "说明两处有什么", construction: "地点 ＋ に ＋ 物品 ＋ が ＋ あります。",
    grammarIds: ["g.に.存在場所", "g.が.主語", "g.ます.1"], fixedWords: [exist],
    slots: [{ name: "firstPlace", words: [room, library] }, { name: "firstObject", words: [water, book] },
      { name: "secondPlace", words: [room, library] }, { name: "secondObject", words: [water, book] }],
    permits: (pick) => pick("firstPlace") !== pick("secondPlace") && pick("firstObject") !== pick("secondObject"),
    render: (pick) => {
      const firstPlace = pick("firstPlace");
      const secondPlace = pick("secondPlace");
      const firstObject = pick("firstObject");
      const secondObject = pick("secondObject");
      return { first: existence(firstPlace, firstObject), second: existence(secondPlace, secondObject),
        comprehension: relationshipQuestions([firstPlace, firstObject], [secondPlace, secondObject], {
          prompt: "哪组地点与物品的关系符合短文？", link: "里有", inverse: ({ label }) => `想拿到「${label}」，按短文应该去哪里？`,
        }) };
    },
  },
  {
    id: "read-at-places", label: "说谁在哪里读书", construction: "人物 ＋ は ＋ 地点 ＋ で ＋ 本 ＋ を ＋ 読みます。",
    grammarIds: activityGrammar, fixedWords: [book, read], slots: [
      { name: "firstPerson", words: [student] }, { name: "firstPlace", words: [room, library, home] },
      { name: "secondPerson", words: [friend] }, { name: "secondPlace", words: [room, library, home] },
    ],
    permits: (pick) => pick("firstPlace") !== pick("secondPlace"),
    render: (pick) => {
      const firstPerson = pick("firstPerson");
      const firstPlace = pick("firstPlace");
      const secondPerson = pick("secondPerson");
      const secondPlace = pick("secondPlace");
      return { first: activity(firstPerson, firstPlace, book, read, "読みます", "よみます"),
        second: activity(secondPerson, secondPlace, book, read, "読みます", "よみます"),
        comprehension: relationshipQuestions([firstPerson, firstPlace], [secondPerson, secondPlace], {
          prompt: "哪组读书地点符合短文？", link: "在", inverse: ({ label }) => `谁在「${label}」读书？`,
        }) };
    },
  },
  {
    id: "eat-at-places", label: "说谁在哪里吃饭", construction: "人物 ＋ は ＋ 地点 ＋ で ＋ 食物 ＋ を ＋ 食べます。",
    grammarIds: activityGrammar, fixedWords: [eat], slots: [
      { name: "firstPerson", words: [self] }, { name: "firstPlace", words: [home, room] },
      { name: "firstObject", words: [fish, meat, vegetables] }, { name: "secondPerson", words: [friend] },
      { name: "secondPlace", words: [home, room] }, { name: "secondObject", words: [fish, meat, vegetables], mayBeIncidental: true },
    ],
    permits: (pick) => pick("firstPlace") !== pick("secondPlace") && pick("firstObject") !== pick("secondObject"),
    render: (pick) => {
      const firstPerson = pick("firstPerson");
      const firstPlace = pick("firstPlace");
      const secondPerson = pick("secondPerson");
      const secondPlace = pick("secondPlace");
      return { first: activity(firstPerson, firstPlace, pick("firstObject"), eat, "食べます", "たべます"),
        second: activity(secondPerson, secondPlace, pick("secondObject"), eat, "食べます", "たべます"),
        comprehension: relationshipQuestions([firstPerson, firstPlace], [secondPerson, secondPlace], {
          prompt: "哪组吃饭地点符合短文？", link: "在", inverse: ({ label }) => `谁在「${label}」吃饭？`,
        }) };
    },
  },
];

function choiceFor(frame: Frame, selection: Selection): PickWord {
  return (name) => {
    const selected = selection.find((slot) => slot.name === name);
    const item = frame.slots.find((slot) => slot.name === name)?.words.find(({ itemId }) => itemId === selected?.itemId);
    if (!item) throw new RegularMaterialScopeError("材料选项缺少所需的词义项。");
    return item;
  };
}

export function buildRegularMaterialScope(catalog: Pick<ContentCatalog, "knowledgePoints">, learner: {
  knownItemIds: ReadonlySet<string>;
  targetItemIds?: ReadonlySet<string>;
}): RegularMaterialScope {
  const allowed = new Set([...learner.knownItemIds, ...(learner.targetItemIds ?? [])]);
  const catalogItems = new Map(catalog.knowledgePoints.filter(({ levels }) => levels.includes("N5")).map((item) => [item.id, item]));
  const matchesWord = ({ itemId, text, reading }: Word) => {
    const item = catalogItems.get(itemId);
    return item?.type === "word" && item.form === text && item.reading === reading;
  };
  const offers = frames.flatMap((frame): RegularFrameOffer[] => {
    const { id, label, construction, grammarIds, fixedWords } = frame;
    if (!grammarIds.every((id) => allowed.has(id) && catalogItems.get(id)?.type === "grammar") ||
        !fixedWords.every((word) => matchesWord(word) && allowed.has(word.itemId))) return [];

    const slots = frame.slots.map(({ name, words, mayBeIncidental }) => ({ name, choices: words.flatMap((word) => {
      const { itemId, label } = word;
      const incidental = !allowed.has(itemId);
      return matchesWord(word) && (!incidental || mayBeIncidental) ? [{ itemId, label, incidental }] : [];
    }) }));
    let combinations: Selection[] = [[]];
    for (const { name, choices } of slots) {
      combinations = combinations.flatMap((selection) => choices.map(({ itemId }) => [...selection, { name, itemId }]));
    }
    combinations = combinations.filter((selection) =>
      selection.filter(({ itemId }) => !allowed.has(itemId)).length <= 1 && frame.permits(choiceFor(frame, selection)));
    if (!combinations.length) return [];
    const usableSlots = slots.map(({ name, choices }) => ({ name, choices: choices.filter(({ itemId }) =>
      combinations.some((selection) => selection.some((slot) => slot.name === name && slot.itemId === itemId))) }));
    return [{ id, label, construction, grammarIds, slots: usableSlots, combinations }];
  });
  return { offers };
}

export function composeRegularMaterial(scope: RegularMaterialScope, proposal: unknown): RegularMaterial {
  const parsed = RegularMaterialProposalSchema.safeParse(proposal);
  if (!parsed.success) throw new RegularMaterialScopeError("模型返回的材料选项格式无效。");
  const { frameId, slots } = parsed.data;
  const frame = frames.find(({ id }) => id === frameId);
  const offer = scope.offers.find(({ id }) => id === frameId);
  const byName = new Map(slots.map(({ name, itemId }) => [name, itemId]));
  if (!frame || !offer || byName.size !== slots.length || !offer.combinations.some((allowed) =>
    allowed.length === slots.length && allowed.every(({ name, itemId }) => byName.get(name) === itemId))) {
    throw new RegularMaterialScopeError("模型选择了超出本课范围的词义、句型或搭配。");
  }
  const { first, second, comprehension } = frame.render(choiceFor(frame, slots));
  const incidentalItemIds = offer.slots.flatMap(({ name, choices }) => choices.filter(({ itemId, incidental }) =>
    incidental && itemId === byName.get(name)).map(({ itemId }) => itemId));
  return {
    kind: "passage", lines: [first.line, second.line],
    itemIds: [...new Set([...frame.grammarIds, ...first.words.map(({ itemId }) => itemId), ...second.words.map(({ itemId }) => itemId)])],
    incidentalItemIds, comprehension,
    production: { prompt: `用日语的礼貌写法表达「${first.zh}」。`, reference: { text: first.line.text, reading: first.line.reading },
      itemIds: [...frame.grammarIds, ...first.words.map(({ itemId }) => itemId)] },
  };
}
