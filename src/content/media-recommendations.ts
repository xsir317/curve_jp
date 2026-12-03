import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import bundledCatalog from "../../content/media-recommendations.json" with { type: "json" };
import { listeningDifficulties, mediaTags } from "../domain/media-recommendations.ts";

export const mediaCatalogFilename = "media-recommendations.json";

const requiredText = z.string().trim().min(1);
const httpsUrl = z.url({ protocol: /^https$/ });
const link = z.object({ label: requiredText, url: httpsUrl });

const recommendation = z.strictObject({
  id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  titleZh: requiredText,
  titleJa: requiredText,
  format: z.enum(["series", "film", "other"]),
  medium: z.enum(["live-action", "animation"]),
  tags: z.array(z.enum(mediaTags)).min(1).refine((tags) => new Set(tags).size === tags.length, "题材重复"),
  listeningDifficulty: z.enum(listeningDifficulties).optional(),
  description: requiredText,
  viewingStatus: z.enum(["watched", "unwatched"]),
  sources: z.array(link).optional(),
  watchLinks: z.array(link).optional(),
  douban: z.object({ score: z.number().min(0).max(10), checkedOn: z.iso.date(), url: httpsUrl }).optional(),
}).refine((work) => work.viewingStatus === "watched" || !!work.sources?.length, {
  path: ["sources"],
  message: "未完整观看的作品需附公开来源",
});

const recommendations = z.array(recommendation).superRefine((works, context) => {
  const ids = new Set<string>();
  for (const [index, { id }] of works.entries()) {
    if (ids.has(id)) {
      context.addIssue({ code: "custom", path: [index, "id"], message: `作品标识重复 ${id}` });
    }
    ids.add(id);
  }
});

export type MediaRecommendation = z.infer<typeof recommendation>;

export function parseMediaRecommendations(data: unknown) {
  return recommendations.parse(data);
}

export function loadMediaRecommendations(directory = process.env.CURVE_MEDIA_CONTENT_DIR) {
  if (directory === undefined) return parseMediaRecommendations(bundledCatalog);
  const content: unknown = JSON.parse(readFileSync(join(directory, mediaCatalogFilename), "utf8"));
  return parseMediaRecommendations(content);
}
