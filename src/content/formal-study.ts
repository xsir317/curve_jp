import type { KnowledgePoint } from "../domain/content.ts";
import type {
  FormalStudyCard, FormalStudyCourse, FormalStudyLevel, FormalStudyQuestion,
} from "../domain/formal-study.ts";
import type { N5StudyUnit } from "./n5-study-curriculum.ts";
import { wholeReadingFor } from "./whole-reading.ts";
import { reviewedContentDigest } from "./reviewed-content-db.ts";

type SourceCard = Omit<FormalStudyCard, "prerequisites"> & { prerequisites?: string[] };
type SourceQuestion = Omit<FormalStudyQuestion, "level" | "contentVersion" | "estimatedSeconds" | "answerMode">;
type CourseSource = {
  version: string;
  modules: {
    id: string;
    title: string;
    lessons: { id: string; title: string; cards: SourceCard[]; questions: SourceQuestion[] }[];
  }[];
};

const n5CardKinds = { word: "vocabulary", grammar: "grammar", kanji_reading: "kanji" } as const;
const answerModes = { choice: "exact", text: "japanese", reading: "kana" } as const;
export const n5DailyLessonId = "n5-daily";

function cardRelations(points: readonly KnowledgePoint[]): Pick<FormalStudyCard, "confusable" | "composedOf" | "zhRelation" | "zhTrap"> {
  const confusable = [...new Set(points.flatMap(({ relations }) => relations.confusable))];
  const composedOf = [...new Set(points.flatMap(({ relations }) => relations.composed_of ?? []))];
  const [word] = points;
  return {
    ...(confusable.length && { confusable }),
    ...(composedOf.length && { composedOf }),
    ...(points.length === 1 && word.type === "word" && {
      zhRelation: word.zh_relation, ...(word.zh_trap && { zhTrap: word.zh_trap }),
    }),
  };
}

export function adaptN5StudyCourse(units: readonly N5StudyUnit[], version = reviewedContentDigest(units),
  { knowledgePoints = [] }: { knowledgePoints?: readonly KnowledgePoint[] } = {}): FormalStudyCourse {
  const pointById = new Map(knowledgePoints.map((point) => [point.id, point]));
  const cards: FormalStudyCard[] = units.map(({ id, type, title, explanation, examples, prerequisites, ...unit }) => {
    const point = pointById.get(id);
    return {
      ...cardRelations(point ? [point] : []),
      id, kind: n5CardKinds[type], title, explanation, pointIds: [id], prerequisites,
      reading: unit.reading, meaning: unit.meaning, requiresKatakana: unit.requiresKatakana, audio: unit.audio,
      examples: examples.map(({ translation, ...example }) => ({ ...example, meaning: translation })),
    };
  });
  const questions: FormalStudyQuestion[] = units.flatMap(({ id, questions }) => questions.map((question, index) => ({
    ...question, id: `${id}:${index + 1}`, cardId: id, item: id, level: "N5", contentVersion: version, lessonId: n5DailyLessonId,
    kind: question.kind === "choice" ? "choice" : question.answerMode === "kana" ? "reading" : "text",
    feedback: "再试一次。", estimatedSeconds: 12,
  })));
  const section = { id: n5DailyLessonId, title: "N5 日课" };
  return {
    level: "N5", planning: "daily", version, audioVersions: {},
    modules: [{ ...section, lessons: [{ ...section, cards, questions }] }],
  };
}

export function adaptLessonStudyCourse(level: FormalStudyLevel, { modules, version }: CourseSource,
  audioVersions: Readonly<Record<string, string>> = {}, knowledgePoints: readonly KnowledgePoint[] = []): FormalStudyCourse {
  const pointById = new Map(knowledgePoints.map((point) => [point.id, point]));
  function adaptCard(card: SourceCard): FormalStudyCard {
    const points = (card.pointIds ?? []).flatMap((id) => {
      const point = pointById.get(id);
      return point ? [point] : [];
    });
    const prerequisites = card.prerequisites ?? [...new Set(points.flatMap(({ relations }) => relations.prereq))];
    return { ...cardRelations(points), ...card, prerequisites };
  }
  function readingVariant(question: SourceQuestion, cards: SourceCard[]) {
    if (question.kind !== "reading" || question.dimension !== "读音" || question.accepted.length !== 1) return;
    const card = cards.find(({ id }) => id === question.cardId);
    if (card?.kind !== "kanji" || card.reading !== question.accepted[0]) return;
    const context = question.prompt.match(/^「([^」]+)」中的「([^」]+)」读什么？/u);
    if (!context || context[2] !== card.title) return;
    const wholeReading = wholeReadingFor(card.title, card.reading, context[1],
      card.examples.map(({ text, reading }) => ({ form: text, reading })));
    return wholeReading ? { wholeReading } : undefined;
  }
  return {
    level, version, planning: "lessons", audioVersions,
    modules: modules.map((module) => ({ ...module, lessons: module.lessons.map((lesson) => ({
      ...lesson, cards: lesson.cards.map(adaptCard),
      questions: lesson.questions.map((question) => ({
        ...question, ...readingVariant(question, lesson.cards), level, contentVersion: version,
        lessonId: lesson.id, answerMode: answerModes[question.kind], estimatedSeconds: 30,
      })),
    })) })),
  };
}
