import type { FormalStudyCard, FormalStudyCourse } from "../src/domain/formal-study.ts";
import type { N4Card, N4Course } from "../src/domain/n4-study.ts";
import type { AdvancedModuleSource, AdvancedVocabularySource } from "./advanced-course-sources.ts";

export type AdvancedIdentityBaseline = {
  n3?: FormalStudyCourse;
  n4?: N4Course;
  n5Words?: readonly { id: string; form: string; reading: string }[];
};

type BaselineCourse = FormalStudyCourse | N4Course;

function courseCards(course: BaselineCourse | undefined) {
  return new Map((course?.modules ?? []).flatMap((module) => module.lessons.flatMap((lesson) =>
    lesson.cards.map((card) => [card.id, card] as const))));
}

// These rows cite the same source ID and teach the same sense in different lessons.
// The explicit list keeps source keys with different meanings independent.
const repeatedVocabulary = new Map<string, string>([
  ["N2-M02-V08", "N2-M01-V03"], // 手続き
  ["N2-M02-V18", "N2-M01-V11"], // 延長, time
  ["N2-M05-V12", "N2-M01-V05"], // 当日
  ["N2-M08-V11", "N2-M03-V18"], // 対応
  ["N2-M08-V17", "N2-M05-V24"], // 定員
  ["N2-M08-V18", "N2-M06-V15"], // 対照
  ["N1-M01-V04", "N2-M06-V21"], // 試み
  ["N1-M02-V24", "N2-M06-V23"], // 譲歩
  ["N1-M03-V02", "N1-M02-V10"], // 照合
  ["N1-M03-V10", "N1-M01-V07"], // 施行
  ["N1-M03-V12", "N1-M01-V06"], // 契機
  ["N1-M04-V04", "N2-M04-V09"], // 点検
  ["N1-M04-V05", "N2-M03-V18"], // 対応, see N1-M07-V22
  ["N1-M04-V19", "N2-M04-V05"], // 見込み
  ["N1-M05-V01", "N2-M05-V13"], // 一律
  ["N1-M05-V17", "N1-M01-V12"], // 著しい
  ["N1-M06-V02", "N1-M03-V14"], // 改修
  ["N1-M06-V06", "N2-M06-V14"], // 配慮
  ["N1-M06-V09", "N2-M06-V02"], // 観点
  ["N1-M06-V11", "N1-M02-V24"], // 譲歩
  ["N1-M06-V14", "N2-M06-V13"], // 優先
  ["N1-M06-V18", "N2-M04-V19"], // 指摘
  ["N1-M07-V14", "N2-M07-V05"], // 恐縮
  ["N1-M07-V19", "N1-M02-V16"], // 訂正
  ["N1-M08-V05", "N2-M03-V05"], // 集計
  ["N1-M08-V10", "N1-M02-V18"], // 前提
  ["N1-M08-V11", "N1-M02-V21"], // 制約
  ["N1-M08-V16", "N1-M04-V17"], // 見通し
  ["N1-M08-V17", "N1-M02-V10"], // 照合
  ["N1-M08-V18", "N2-M06-V20"], // 採用
  ["N1-M08-V24", "N2-M08-V24"], // 付録
]);

const repeatedGrammar = new Map([
  ["N1-M08-G08", "N1-M03-G03"],
  ["N1-M08-G09", "N1-M02-G19"],
  ["N1-M08-G10", "N1-M05-G08"],
  ["N1-M08-G11", "N1-M04-G16"],
]);
const n3GrammarRefs = new Map([
  ["N2-M01-G23", "card.n3.kakeru"],
  ["N1-M08-G07", "card.n3.779c980843"], // もっとも is a vocabulary point in N3.
]);

function singlePoint(card: FormalStudyCard | N4Card | undefined) {
  return card?.pointIds?.length === 1 ? card.pointIds[0] : undefined;
}

function uniquePoint(points: string[]) {
  return new Set(points).size === 1 ? points[0] : undefined;
}

function localPoint(kind: "g" | "w", id: string) {
  const key = id.toLowerCase();
  return `${kind}.${key.slice(0, 2)}.${key}`;
}

export function resolveAdvancedPointIds(modules: AdvancedModuleSource[], baseline: AdvancedIdentityBaseline):
  { pointIds: Map<string, string>; unresolved: { id: string; source: string }[] } {
  const pointIds = new Map<string, string>();
  const unresolved = new Map<string, string>();
  const n3 = courseCards(baseline.n3);
  const n4 = courseCards(baseline.n4);
  const n5Words = new Map((baseline.n5Words ?? []).map((word) => [word.id, word]));
  const words = new Map(modules.flatMap(({ vocabulary }) => vocabulary.map((row) => [row.id, row] as const)));
  const grammar = new Map(modules.flatMap((module) => module.grammar.map((row) => [row.id, row] as const)));

  function lowerVocabularyPoint(row: AdvancedVocabularySource) {
    const n4Points = row.sourceIds.filter((id) => /^V\d+$/u.test(id)).flatMap((id) => {
      const card = n4.get(`card.n4.${id.toLowerCase()}`);
      const point = singlePoint(card);
      return card?.kind === "vocabulary" && point ? [point] : [];
    });
    if (n4Points.length) return uniquePoint(n4Points);
    const n5Reference = /\x60(w\.[^\x60]+)\x60/u.exec(row.source)?.[1];
    if (n5Reference && n5Words.has(n5Reference)) return n5Reference;
    const candidates = row.sourceIds.flatMap((id) => {
      const owner = id === "66f0a4d12b" ? "n3-local-makoto" : id;
      const card = n3.get(`card.n3.${owner}`);
      const point = singlePoint(card);
      return card?.kind === "vocabulary" && point ? [{ card, point }] : [];
    });
    return uniquePoint(candidates.map(({ point }) => point)) ?? uniquePoint(candidates.filter(({ card }) =>
      card.title === row.form && row.readings.includes(card.reading ?? "")).map(({ point }) => point));
  }

  function vocabularyPoint(row: AdvancedVocabularySource, visiting = new Set<string>()): string {
    const saved = pointIds.get(row.id);
    if (saved) return saved;
    const independent = localPoint("w", row.id);
    if (visiting.has(row.id)) {
      unresolved.set(row.id, `复用编号出现循环。 ${row.source}`);
      return independent;
    }
    if (row.id === "N1-M08-V03") {
      // The N1 line-extension sense has its own identity; the builder also attaches the reviewed N2 duration sense.
      pointIds.set(row.id, independent);
      return independent;
    }
    const explicit = row.cardType === "跨级复现" ?
      [...row.source.matchAll(/\bN[12]-M\d{2}-V\d{2}\b/gu)].map(([id]) => id).filter((id) => id !== row.id) : [];
    const target = repeatedVocabulary.get(row.id) ?? explicit[0];
    let pointId: string | undefined;
    if (target) {
      const owner = words.get(target);
      if (owner) {
        pointId = vocabularyPoint(owner, new Set([...visiting, row.id]));
      } else {
        unresolved.set(row.id, `未找到所指课卡 ${target}。 ${row.source}`);
      }
    } else if (row.cardType === "跨级复现") {
      pointId = lowerVocabularyPoint(row);
      if (!pointId) unresolved.set(row.id, `现有课程中未找到该词卡明确引用的唯一知识点。 ${row.source}`);
    }
    pointIds.set(row.id, pointId ?? independent);
    return pointId ?? independent;
  }

  for (const row of words.values()) vocabularyPoint(row);
  for (const row of grammar.values()) {
    const sourceCardId = n3GrammarRefs.get(row.id);
    const ownerId = repeatedGrammar.get(row.id);
    const owner = ownerId ? grammar.get(ownerId) : undefined;
    const pointId = sourceCardId ? singlePoint(n3.get(sourceCardId)) : owner ? localPoint("g", owner.id) : undefined;
    if (!pointId && (sourceCardId || ownerId)) {
      unresolved.set(row.id, `未找到语法复用目标 ${sourceCardId ?? ownerId}。 ${row.sourceKey} · ${row.form}`);
    }
    pointIds.set(row.id, pointId ?? localPoint("g", row.id));
  }
  for (const { kanji } of modules) {
    for (const row of kanji) pointIds.set(row.id, `kr.${row.glyph}.${row.reading}`);
  }
  return { pointIds, unresolved: [...unresolved].map(([id, source]) => ({ id, source })) };
}
