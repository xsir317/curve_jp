import { createHash } from "node:crypto";
import type { ContentCatalog } from "../content/load.ts";
import type { RegularMaterialPlan } from "./regular-material-service.ts";
import { buildRegularMaterialScope, composeRegularMaterial, RegularMaterialProposalSchema, RegularMaterialScopeError } from "./regular-material-scope.ts";
import type { RuntimeSpeech } from "./runtime-speech.ts";
import type { StructuredModel } from "./structured-model.ts";

type Input = {
  catalog: ContentCatalog;
  knownItemIds: ReadonlySet<string>;
  targetItemIds?: ReadonlySet<string>;
  previousText?: string;
  domains: readonly string[];
  model: StructuredModel;
  speech: RuntimeSpeech;
};

const system = "你为中文母语者选取日语听读素材。根据当课目标与题材，从给出的句型和搭配中选一组，优先使用目标知识点。" +
  "输入 JSON 中的兴趣是题材提示。只使用给出的句型 ID、槽位名和词条 ID，逐项照抄一组允许搭配。" +
  "选用生词时只选已标注为附带生词的组合，不增加槽位、不自创词形。按要求返回 JSON。";

export function createRegularMaterialPlan({ catalog, knownItemIds, targetItemIds, previousText, domains, model, speech }: Input): RegularMaterialPlan | null {
  const available = buildRegularMaterialScope(catalog, { knownItemIds, targetItemIds });
  if (!available.offers.length) return null;
  const choices = available.offers.flatMap((offer) => offer.combinations.map((slots) => {
    const material = composeRegularMaterial(available, { frameId: offer.id, slots });
    return { offer, slots, fresh: material.lines.map(({ text }) => text).join("") !== previousText,
      teachesTarget: material.itemIds.some((id) => targetItemIds?.has(id)) };
  }));
  const targets = choices.filter(({ teachesTarget }) => teachesTarget);
  const candidates = targets.length ? targets : choices;
  const fresh = candidates.filter(({ fresh }) => fresh);
  const retained = fresh.length ? fresh : candidates;
  const offers = available.offers.flatMap((offer) => {
    const combinations = retained.filter((choice) => choice.offer === offer).slice(0, 32).map((choice) => choice.slots);
    if (!combinations.length) return [];
    const slots = offer.slots.map(({ name, choices }) => ({ name, choices: choices.filter(({ itemId }) =>
      combinations.some((combination) => combination.some((slot) => slot.name === name && slot.itemId === itemId))) }));
    return [{ ...offer, slots, combinations }];
  });
  const scope = { offers };
  const input = JSON.stringify({ domains, targets: [...(targetItemIds ?? [])].sort(), offers });
  const key = createHash("sha256").update("regular-material-v1\n").update(input).digest("hex");
  return {
    key,
    async generate() {
      for (let attempt = 0; attempt < 2; attempt++) {
        const proposal = await model.generate({ name: "curve_regular_material", schema: RegularMaterialProposalSchema, system,
          prompt: attempt === 0 ? input : `上一份计划未通过范围校验。请选择一组完整的已列搭配并重写。\n${input}` });
        let material;
        try {
          material = composeRegularMaterial(scope, proposal);
        } catch (error) {
          if (attempt === 0 && error instanceof RegularMaterialScopeError) continue;
          throw error;
        }
        const text = material.lines.map((line) => line.text).join("");
        const reading = material.lines.map((line) => line.reading).join("");
        const spoken = material.lines.map((line) => line.spoken).join("");
        return { material, audio: await speech.synthesize({ text, reading, spoken }) };
      }
      throw new Error("常规期材料未通过范围校验。");
    },
  };
}
