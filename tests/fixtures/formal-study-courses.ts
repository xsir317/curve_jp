import type { FormalStudyCourse } from "../../src/domain/formal-study.ts";

const entries = {
  N2: { title: "見通し", reading: "みとおし", meaning: "前景，展望" },
  N1: { title: "顕著", reading: "けんちょ", meaning: "显著，明显" },
} as const;

export function advancedCourseFixture(level: keyof typeof entries): FormalStudyCourse {
  const word = entries[level];
  const version = `fixture-${level.toLowerCase()}-v1`;
  const item = `fixture.word.${word.title}`;
  return {
    level, version, planning: "lessons", audioVersions: {},
    modules: [{ id: "module", title: "测试课程", lessons: [{
      id: "lesson", title: "测试课次",
      cards: [{ id: "card", kind: "vocabulary", ...word, explanation: word.meaning, pointIds: [item], examples: [], prerequisites: [] }],
      questions: [{
        id: "reading", cardId: "card", level, contentVersion: version, kind: "reading", prompt: `「${word.title}」怎么读？`,
        feedback: word.reading, accepted: [word.reading], answerMode: "kana", item, dimension: "读音", estimatedSeconds: 30,
      }],
    }] }],
  };
}
