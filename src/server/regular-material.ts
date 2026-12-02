import type { DatabaseSync } from "node:sqlite";
import { loadContent, type ContentCatalog } from "../content/load.ts";
import { resolveContentScope } from "../content/release-scope.ts";
import { MASTERY_DIMENSIONS_BY_TYPE } from "../domain/content.ts";
import { getDatabase } from "./database.ts";
import { katakanaEligible as hasCompletedCoreStarter } from "./katakana-content.ts";
import { readKanaExitTargets, readLearnerEvidence, readLearnerMilestoneTargets } from "./learner-events.ts";
import { isMastered, replayMastery } from "./mastery.ts";
import { createRegularMaterialPlan } from "./regular-material-generator.ts";
import { buildRegularMaterialScope, composeRegularMaterial, type RegularMaterial } from "./regular-material-scope.ts";
import { RegularMaterialService } from "./regular-material-service.ts";
import { createRuntimeSpeech, type RuntimeSpeech } from "./runtime-speech.ts";
import { createStructuredModel, type StructuredModel } from "./structured-model.ts";

export function configuredRegularMaterial(env: Record<string, string | undefined> = process.env) {
  if (env.CURVE_REGULAR_MATERIAL !== "1" || resolveContentScope(env.CURVE_CONTENT_SCOPE) !== "trial") return null;
  const model = createStructuredModel(env);
  const speech = createRuntimeSpeech(env);
  return model && speech ? { model, speech } : null;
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
  runtime: { model: StructuredModel; speech: RuntimeSpeech }, clock: () => Date = () => new Date()) {
  const completed = (user: string) => readLearnerMilestoneTargets(database, user, "starter_completed");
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
      const masteredItems = new Set(catalog.knowledgePoints.filter(({ id, type }) =>
        MASTERY_DIMENSIONS_BY_TYPE[type].every((dim) => masteredDimensions.has(`${id}:${dim}`))).map(({ id }) => id));
      const row = database.prepare("SELECT domains FROM account_profiles WHERE user_id = ?").get(user) as { domains: string } | undefined;
      const domains = row ? JSON.parse(row.domains) as string[] : [];
      const history = database.prepare(`SELECT payload FROM regular_materials WHERE user_id = ? AND phase = 'completed'
        ORDER BY completed_day DESC`).all(user) as { payload: string }[];
      const recent = history.map(({ payload }) => JSON.parse(payload) as RegularMaterial);
      const completedItems = new Set(recent.flatMap(({ itemIds, incidentalItemIds }) =>
        itemIds.filter((item) => !incidentalItemIds.includes(item))));
      const previousText = recent[0]?.lines.map(({ text }) => text).join("");
      return createRegularMaterialPlan({ catalog, knownItemIds, targetItemIds: nextTarget(catalog, knownItemIds, masteredItems, completedItems),
        previousText, domains, ...runtime });
    },
    clock,
  });
}

let regular: RegularMaterialService | undefined;
export function getRegularMaterialService() {
  const runtime = configuredRegularMaterial();
  if (!runtime) return null;
  return regular ??= createRegularMaterialService(getDatabase(), loadContent(), runtime);
}
