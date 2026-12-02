import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import { NonBlankText } from "../domain/fields.ts";
import type { ContentCatalog } from "./load.ts";

const Role = z.enum(["demonstrative", "person", "place", "thing", "drink", "food", "readable", "action", "exist", "transport", "go"]);
const FrameId = z.enum(["drinks-by-demonstrative", "objects-at-places", "read-at-places", "eat-at-places", "travel-to-places"]);
const Frames = z.array(z.strictObject({
  id: FrameId, label: NonBlankText, construction: NonBlankText,
  grammarIds: z.array(NonBlankText).min(1), fixedWords: z.array(NonBlankText).min(1),
  slots: z.record(NonBlankText, z.array(NonBlankText).min(1)),
  distinct: z.array(z.tuple([NonBlankText, NonBlankText])), incidentalSlot: NonBlankText.optional(),
})).length(FrameId.options.length);

const ReadingData = z.strictObject({
  words: z.record(NonBlankText, z.strictObject({
    label: NonBlankText, roles: z.array(Role).min(1), incidental: z.literal(true).optional(),
    takes: z.enum(["drink", "food", "readable"]).optional(),
  })),
  frames: Frames,
});
export type ReadingRole = z.infer<typeof Role>;
export const regularReadingGrammar = {
  nominal: ["g.は.主題", "g.です.名詞"],
  existence: ["g.に.存在場所", "g.が.主語", "g.ます.1"],
  activity: ["g.は.主題", "g.で.場所", "g.を.対象", "g.ます.1"],
  travel: ["g.は.主題", "g.で.手段", "g.に.目的地", "g.ます.1"],
} as const;

const frameContracts = {
  "drinks-by-demonstrative": { form: "nominal", fixed: ["w.これ.1", "w.それ.1"], slots: { nearDrink: "drink", farDrink: "drink" } },
  "objects-at-places": { form: "existence", fixed: ["w.ある.1"],
    slots: { firstPlace: "place", firstObject: "thing", secondPlace: "place", secondObject: "thing" } },
  "read-at-places": { form: "activity", fixed: ["w.本.1", "w.読む.1"],
    slots: { firstPerson: "person", firstPlace: "place", secondPerson: "person", secondPlace: "place" } },
  "eat-at-places": { form: "activity", fixed: ["w.食べる.1"],
    slots: { firstPerson: "person", firstPlace: "place", firstObject: "food", secondPerson: "person", secondPlace: "place", secondObject: "food" } },
  "travel-to-places": { form: "travel", fixed: ["w.電車.1", "w.行く.1"],
    slots: { firstPerson: "person", firstPlace: "place", secondPerson: "person", secondPlace: "place" } },
} as const satisfies Record<z.infer<typeof FrameId>, {
  form: keyof typeof regularReadingGrammar; fixed: string[]; slots: Record<string, ReadingRole>;
}>;

function matches(values: readonly string[], required: readonly string[]) {
  return values.length === required.length && required.every((value) => values.includes(value));
}

let data: z.infer<typeof ReadingData> | undefined;
export function regularReadingData() {
  if (data) return data;
  const parsed = ReadingData.parse(JSON.parse(readFileSync(resolve("content", "regular-reading.json"), "utf8")));
  if (new Set(parsed.frames.map(({ id }) => id)).size !== parsed.frames.length) throw new Error("常规期阅读句框重复。");
  for (const { id, fixedWords, grammarIds, slots, distinct, incidentalSlot } of parsed.frames) {
    const { form, fixed, slots: requiredSlots } = frameContracts[id];
    if (!matches(grammarIds, regularReadingGrammar[form]) || !matches(fixedWords, fixed) ||
        !matches(Object.keys(slots), Object.keys(requiredSlots)) ||
        Object.entries(requiredSlots).some(([slot, role]) => slots[slot].some((wordId) => !parsed.words[wordId]?.roles.includes(role))) ||
        distinct.some(([first, second]) => !slots[first] || !slots[second] || first === second) ||
        (incidentalSlot && (id !== "eat-at-places" || incidentalSlot !== "secondObject" ||
          !slots[incidentalSlot]?.every((wordId) => parsed.words[wordId]?.incidental)))) {
      throw new Error(`常规期阅读句框槽位或词义角色无效 ${id}`);
    }
  }
  data = parsed;
  return data;
}

export function checkRegularReadingContent(catalog: Pick<ContentCatalog, "knowledgePoints">) {
  const { words, frames } = regularReadingData();
  const items = new Map(catalog.knowledgePoints.filter(({ levels }) => levels.includes("N5")).map((item) => [item.id, item.type]));
  for (const [id, word] of Object.entries(words)) {
    if (items.get(id) !== "word" || word.roles.includes("action") !== Boolean(word.takes) ||
        (word.incidental && !word.roles.some((role) => role === "food" || role === "drink"))) {
      throw new Error(`常规期阅读词项或词义角色无效 ${id}`);
    }
  }
  for (const { id, fixedWords, grammarIds } of frames) {
    if (grammarIds.some((id) => items.get(id) !== "grammar") || fixedWords.some((wordId) => !words[wordId])) {
      throw new Error(`常规期阅读句框引用无效 ${id}`);
    }
  }
}
