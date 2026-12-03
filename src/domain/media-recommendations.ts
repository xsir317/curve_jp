import type { MediaRecommendation } from "../content/media-recommendations.ts";

export const mediaCategories = {
  all: "全部",
  drama: "日剧",
  film: "电影",
  anime: "动漫",
  other: "其他",
} as const;

export const mediaTags = [
  "日常", "体育", "职场", "美食", "奇幻", "科幻", "青春", "悬疑", "科普", "历史", "音乐", "医疗", "律政", "爱情",
] as const;

export const listeningDifficulties = ["easy", "medium", "hard"] as const;
export type ListeningDifficulty = (typeof listeningDifficulties)[number];

export const listeningDifficultyLabels = {
  easy: "较易",
  medium: "中等",
  hard: "较难",
} satisfies Record<ListeningDifficulty, string>;

export type MediaFilters = {
  category: keyof typeof mediaCategories;
  tags: readonly (typeof mediaTags)[number][];
  listeningDifficulty: ListeningDifficulty | "all";
};

const matchesCategory = {
  all: () => true,
  drama: ({ format, medium }) => format === "series" && medium === "live-action",
  film: ({ format }) => format === "film",
  anime: ({ format, medium }) => format !== "other" && medium === "animation",
  other: ({ format }) => format === "other",
} satisfies Record<MediaFilters["category"], (work: MediaRecommendation) => boolean>;

export function filterMediaRecommendations(works: readonly MediaRecommendation[], filters: MediaFilters) {
  return works.filter((work) => matchesCategory[filters.category](work)
    && filters.tags.every((tag) => work.tags.includes(tag))
    && (filters.listeningDifficulty === "all" || work.listeningDifficulty === filters.listeningDifficulty));
}
