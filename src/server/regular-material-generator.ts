import { createHash } from "node:crypto";
import type { ContentCatalog } from "../content/load.ts";
import { regularReadingData } from "../content/regular-reading.ts";
import { allowedWritingGrammar, RegularWritingSchema, validateRegularWriting } from "./regular-free-reading.ts";
import type { RegularMaterialPlan } from "./regular-material-service.ts";
import { buildRegularMaterialScope, composeRegularMaterial, RegularMaterialScopeError, type RegularMaterial } from "./regular-material-scope.ts";
import type { StructuredModel } from "./structured-model.ts";

type Diagnostic = { model: string; rewrites: number; fallback: boolean };
type Input = {
  catalog: ContentCatalog;
  knownItemIds: ReadonlySet<string>;
  targetItemIds?: ReadonlySet<string>;
  previousText?: string;
  domains: readonly string[];
  model: StructuredModel;
  diagnose?: (diagnostic: Diagnostic) => void;
};

const system = "你为中文母语的 N5 学员自由写一段自然、简短、有具体情境的日语阅读。按兴趣写 2 至 3 句，每句用句号结束，照顾当课目标。" +
  "只使用提供的词和具体语法用法。仅支持指示词＋は＋事物＋です、地点＋に＋物品＋が＋あります、人物＋は＋地点＋で＋宾语＋を＋及物动词ます形、人物＋は＋交通工具＋で＋目的地＋に＋行きます。" +
  "后两种可交换中间两个助词成分。用角色匹配词语，例如动作「飲む」配饮品。助词「で」在动作地点和出行手段不同，助词「に」在存在地点和出行目的地不同。避免附加从句、提问和省略。" +
  "至少两句要有同类但各自不同的指代、物品地点或人物地点关系，便于制作理解题。最多可在第二或第三句的动作直接宾语使用一个列出的附带生词。" +
  "仅填写正文 lines，不写结构标注、答案、翻译或注音。";

function recordDiagnostic(diagnostic: Diagnostic) {
  console.info("regular_material_generation", diagnostic);
}

export function createRegularMaterialPlan({ catalog, knownItemIds, targetItemIds = new Set<string>(), previousText, domains, model,
  diagnose = recordDiagnostic }: Input): RegularMaterialPlan | null {
  const available = buildRegularMaterialScope(catalog, { knownItemIds, targetItemIds });
  const fallbacks = available.offers.flatMap((offer) => offer.combinations.map((slots) =>
    composeRegularMaterial(available, { frameId: offer.id, slots })));
  if (!fallbacks.length) return null;
  const teachesTarget = (material: RegularMaterial) => material.itemIds.some((id) => targetItemIds.has(id));
  const isFresh = (material: RegularMaterial) => material.lines.map(({ text }) => text).join("") !== previousText;
  const fallback = fallbacks.find((material) => teachesTarget(material) && isFresh(material)) ??
    fallbacks.find(teachesTarget) ?? fallbacks.find(isFresh) ?? fallbacks[0];

  const requested = new Set([...knownItemIds, ...targetItemIds]);
  const allowed = new Set(catalog.knowledgePoints.filter(({ id, levels }) => requested.has(id) && levels.includes("N5")).map(({ id }) => id));
  const data = regularReadingData().words;
  const words = [...available.words.values()].filter(({ itemId }) => allowed.has(itemId) || data[itemId].incidental)
    .map(({ itemId, text }) => ({ id: itemId, text, roles: data[itemId].roles,
      ...(data[itemId].takes && { object: data[itemId].takes }), incidental: !allowed.has(itemId) }));
  const input = JSON.stringify({ domains, targets: [...targetItemIds].sort(), words,
    grammar: allowedWritingGrammar(catalog, allowed), previousText });
  const modelId = model.modelId ?? "unreported";
  const key = createHash("sha256").update("regular-material-v3\n").update(modelId).update(input).update(JSON.stringify(fallback)).digest("hex");
  function withTargets(material: RegularMaterial) {
    return { ...material, targetItemIds: material.itemIds.filter((id) => targetItemIds.has(id) && !material.incidentalItemIds.includes(id)) };
  }

  return {
    key,
    async generate() {
      let violation: string | undefined;
      let rewrites = 0;
      for (let attempt = 0; attempt < 2; attempt++) {
        const prompt = violation ? "上一稿未通过校验。请针对下述问题重写一篇完整材料。\n" + violation + "\n" + input : input;
        rewrites = attempt;
        let writing;
        try {
          const proposal = await model.generate({ name: "curve_regular_material", schema: RegularWritingSchema, system, prompt });
          writing = RegularWritingSchema.safeParse(proposal);
        } catch {
          break;
        }
        if (!writing.success) {
          violation = "JSON 只应有 lines 字段，含两个或三个日语句子。";
          continue;
        }
        try {
          const material = await validateRegularWriting(catalog, available.words, allowed, targetItemIds, writing.data);
          if (!isFresh(material)) throw new RegularMaterialScopeError("与上一次阅读完全相同，请换一组场景和关系。");
          diagnose({ model: modelId, rewrites, fallback: false });
          return withTargets(material);
        } catch (error) {
          if (!(error instanceof RegularMaterialScopeError)) throw error;
          violation = error.message;
        }
      }
      diagnose({ model: modelId, rewrites, fallback: true });
      return withTargets(fallback);
    },
  };
}
