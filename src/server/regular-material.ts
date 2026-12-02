import type { DatabaseSync } from "node:sqlite";
import { loadContent, type ContentCatalog } from "../content/load.ts";
import { resolveContentScope } from "../content/release-scope.ts";
import { MASTERY_DIMENSIONS_BY_TYPE } from "../domain/content.ts";
import { getDatabase } from "./database.ts";
import { katakanaEligible as hasCompletedCoreStarter } from "./katakana-content.ts";
import { readKanaExitTargets, readLearnerEvidence, readLearnerMilestoneTargets, readRegularCoveredItems } from "./learner-events.ts";
import { isMastered, replayMastery } from "./mastery.ts";
import { assessedStarterDimensions } from "./mastery-dimensions.ts";
import { createRegularMaterialPlan } from "./regular-material-generator.ts";
import { buildRegularMaterialScope, composeRegularMaterial, type RegularMaterial } from "./regular-material-scope.ts";
import { RegularMaterialService } from "./regular-material-service.ts";
import { createStructuredModel, type StructuredModel } from "./structured-model.ts";

export function configuredRegularMaterial(env: Record<string, string | undefined> = process.env) {
  if (env.CURVE_REGULAR_MATERIAL !== "1" || resolveContentScope(env.CURVE_CONTENT_SCOPE) !== "trial") return null;
  return createStructuredModel(env);
}

function nextTarget(catalog: ContentCatalog, knownItemIds: ReadonlySet<string>, masteredItems: ReadonlySet<string>,
  completedItems: ReadonlySet<string>) {
  const front = catalog.knowledgePoints.filter((item) => (item.type === "word" || item.type === "grammar") &&
    item.levels.includes("N5") && !knownItemIds.has(item.id) && !completedItems.has(item.id) &&
    item.relations.prereq.every((id) => masteredItems.has(id)));
  const possible = new Set(front.map(({ id }) => id));
  const expanded = buildRegularMaterialScope(catalog, { knownItemIds, targetItemIds: possible });
  const inFrames = new Set(expanded.offers.flatMap(({ id: frameId, combinations }) => combinations.flatMap((slots) =>
    composeRegularMaterial(expanded, { frameId, slots }).itemIds)));
  for (const { id } of front) {
    if (!inFrames.has(id)) continue;
    const targetItemIds = new Set([id]);
    const scope = buildRegularMaterialScope(catalog, { knownItemIds, targetItemIds });
    if (scope.offers.some(({ id: frameId, combinations }) => combinations.some((slots) =>
      composeRegularMaterial(scope, { frameId, slots }).itemIds.includes(id)))) return targetItemIds;
  }
}

export function createRegularMaterialService(database: DatabaseSync, catalog: ContentCatalog,
  model: StructuredModel, clock: () => Date = () => new Date()) {
  const completed = (user: string) => readLearnerMilestoneTargets(database, user, "starter_completed");
  const labels = new Map(catalog.knowledgePoints.map((item) => [item.id, item.type === "grammar" ? item.pattern : item.form]));
  return new RegularMaterialService(database, {
    eligible(user) {
      return hasCompletedCoreStarter(catalog, completed(user)) && readKanaExitTargets(database, user, "hiragana").size > 0;
    },
    plan(user) {
      const lessons = completed(user);
      const knownItemIds = new Set(catalog.starterLessons.filter(({ id }) => lessons.has(id)).flatMap(({ targets }) => targets));
      const now = clock();
      const cutoff = now.getTime();
      const events = readLearnerEvidence(database, user);
      for (const event of events) {
        if ("outcome" in event && event.evidence === "strong" && event.outcome === "pass" && Date.parse(event.ts) <= cutoff) {
          knownItemIds.add(event.item);
        }
      }
      const masteredDimensions = new Set(replayMastery(events, user, now).filter(isMastered).map(({ item, dim }) => `${item}:${dim}`));
      const assessable = assessedStarterDimensions(catalog, lessons);
      const masteredItems = new Set(catalog.knowledgePoints.flatMap(({ id, type }) => {
        const dimensions = type === "kana" ? MASTERY_DIMENSIONS_BY_TYPE.kana : [...(assessable.get(id) ?? [])];
        return dimensions.length && dimensions.every((dim) => masteredDimensions.has(`${id}:${dim}`)) ? [id] : [];
      }));
      const row = database.prepare("SELECT domains FROM account_profiles WHERE user_id = ?").get(user) as { domains: string } | undefined;
      const domains = row ? JSON.parse(row.domains) as string[] : [];
      const history = database.prepare(`SELECT payload FROM regular_materials WHERE user_id = ? AND phase = 'completed'
        ORDER BY completed_day DESC LIMIT 1`).get(user) as { payload: string } | undefined;
      const recent = history ? JSON.parse(history.payload) as RegularMaterial : undefined;
      const completedItems = readRegularCoveredItems(database, user);
      const previousText = recent?.lines.map(({ text }) => text).join("");
      return createRegularMaterialPlan({ catalog, knownItemIds, targetItemIds: nextTarget(catalog, knownItemIds, masteredItems, completedItems),
        previousText, domains, model });
    },
    clock,
    itemLabel: (id) => labels.get(id),
  });
}

let regular: RegularMaterialService | undefined;
export function getRegularMaterialService() {
  const model = configuredRegularMaterial();
  if (!model) return null;
  return regular ??= createRegularMaterialService(getDatabase(), loadContent(), model);
}

let recoveryStarted = false;
export function startRegularMaterialRecovery() {
  if (recoveryStarted) return;
  const service = getRegularMaterialService();
  if (!service) return;
  recoveryStarted = true;

  const recover = async () => {
    try {
      await service.resumePending();
    } catch (error) {
      console.error("常规期阅读任务恢复失败。", error);
    } finally {
      setTimeout(() => void recover(), 10_000).unref();
    }
  };
  void recover();
}
