import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseEnv } from "node:util";

const folder = new URL("../docs/reviews/n5/generation-experiment/", import.meta.url);
const readJson = (path) => JSON.parse(readFileSync(new URL(path, folder), "utf8"));
const resultsFile = (provider) => new URL(`${provider}.json`, folder);
const models = { deepseek: "deepseek-flash", qwen: "qwen3.8-flash", "qwen4-max": "qwen4-max" };
const providers = Object.keys(models);
const promptVersion = ({ messages }) => createHash("sha256").update(JSON.stringify(messages)).digest("hex");

/** @typedef {{ form: string, readings: string[] }} Word */
/** @typedef {{ id: string, lesson: string, situation: string }} Scenario */
/** @typedef {{ id: string, lines: string[] }} Dialogue */

const instructions = `你为中文母语者编写日语起步期的双人短对话。每个指定场景写两至三轮短台词，每轮一条简短日语句子。尽量让应答在日常场合自然，完整表达场景的主要意思。
所有实词必须来自给定的核心课词表。允许给定词的普通异写与自然活用；禁止造新复合词、阿拉伯数字、人物或地名、片假名词。数量、日期、时刻只用给定表达。不要直接借用中文场景里的其他词。词表中同字的假名只供你理解，成稿只输出日语。
语法限于这些起步结构：です／ですか／でした／ではありません，动词的ます／ますか／ました／ません／ませんでした，形容词加です，の定语，助词は・が・を・と・に・へ・で・も・か・ね・よ和から／まで，場所に物があります／人がいます，AとBとどちらが…／Aのほうが…，数量加ください，ます形加ましょう，以及て形的顺接、て形加ください。可以省略已知主语。台词不用 A:、B:、说明、译文或引号。
只返回 JSON 对象，格式为 {"rows":[{"id":"E01","lines":["これはお茶ですか。","はい、お茶です。"]}]}。例子只说明格式。十个场景全部生成，每个编号出现一次。`;

export function buildExperiment() {
  /** @type {Word[]} */
  const words = readJson("allowlist.json");
  /** @type {Scenario[]} */
  const scenarios = readJson("scenarios.json");
  if (words.length !== 150 || scenarios.length !== 10) throw new Error("实验设计须使用 150 个核心词形和 10 个场景。");
  const allowlist = words.map(({ form, readings }) => `${form}（${readings.join("／")}）`).join("、");
  const scenarioText = scenarios.map(({ id, situation }) => `${id} ${situation}`).join("\n");
  const messages = [{ role: "system", content: instructions },
    { role: "user", content: `词表\n${allowlist}\n\n场景\n${scenarioText}` }];
  return { words, scenarios, messages };
}

/** @param {readonly string[]} scenarioIds */
function strictDialogueFormat(scenarioIds) {
  return { type: "json_schema", json_schema: { name: "starter_dialogues", strict: true, schema: {
    type: "object", required: ["rows"], additionalProperties: false, properties: {
      rows: { type: "array", minItems: scenarioIds.length, maxItems: scenarioIds.length, items: {
        type: "object", required: ["id", "lines"], additionalProperties: false, properties: {
          id: { type: "string", enum: scenarioIds },
          lines: { type: "array", minItems: 2, maxItems: 3, items: { type: "string", minLength: 1 } },
        },
      } },
    },
  } } };
}

/** @param {readonly string[]} [scenarioIds] */
export function makeProviderRequest(provider, messages, env, scenarioIds) {
  if (!providers.includes(provider)) throw new Error(`候选模型只能是 ${providers.join("、")}。`);
  if (scenarioIds && provider !== "qwen4-max") throw new Error("本实验的严格 JSON 补测使用 qwen4-max。");
  const response_format = scenarioIds ? strictDialogueFormat(scenarioIds) : { type: "json_object" };
  const common = { messages, stream: false, max_tokens: 2200, temperature: 0.3, response_format };
  if (provider === "deepseek") {
    if (!env.DEEPSEEK_API_KEY) throw new Error("未配置 DeepSeek 凭证。");
    return { endpoint: "https://api.deepseek.com/chat/completions", token: env.DEEPSEEK_API_KEY,
      body: { ...common, model: models.deepseek, thinking: { type: "disabled" } } };
  }
  const hostname = env.DASHSCOPE_HOST;
  if (!/^llm-[a-z0-9]+\.cn-beijing\.maas\.aliyuncs\.com$/u.test(hostname ?? "")) {
    throw new Error("未配置阿里云北京百炼的官方工作空间域名。");
  }
  if (!env.DASHSCOPE_API_KEY) throw new Error("未配置百炼凭证。");
  return { endpoint: `https://${hostname}/compatible-mode/v1/chat/completions`, token: env.DASHSCOPE_API_KEY,
    body: { ...common, model: models[provider], enable_thinking: false } };
}

/**
 * @param {string} content
 * @param {Scenario[]} scenarios
 * @returns {Dialogue[]}
 */
export function parseExperimentOutput(content, scenarios) {
  let output;
  try {
    output = JSON.parse(content);
  } catch {
    throw new Error("响应正文须为 JSON 对象。");
  }
  if (!Array.isArray(output?.rows)) throw new Error("响应 JSON 缺少 rows 数组。");
  if (output.rows.length !== scenarios.length) throw new Error(`响应须包含 ${scenarios.length} 个场景，收到 ${output.rows.length} 个。`);
  const known = new Set(scenarios.map(({ id }) => id));
  /** @type {Map<string, Dialogue>} */
  const rows = new Map();
  for (const row of output.rows) {
    if (!known.has(row?.id) || rows.has(row.id)) throw new Error("存在未知或重复的场景编号。");
    if (!Array.isArray(row.lines) || row.lines.length < 2 || row.lines.length > 3 ||
        !row.lines.every((line) => typeof line === "string" && line.trim() && !/[\r\n]/u.test(line))) {
      throw new Error(`${row.id} 须返回两到三条非空台词。`);
    }
    rows.set(row.id, { id: row.id, lines: row.lines.map((line) => line.trim()) });
  }
  return scenarios.map(({ id }) => rows.get(id));
}

const publicCode = (value) => typeof value === "string" && /^[a-z0-9_.-]{1,80}$/iu.test(value) ? value : null;
const numericUsage = (value) => Number.isSafeInteger(value) && value >= 0 ? value : null;

async function sendOnce(provider, envPath, experiment, strictJson) {
  const file = resultsFile(provider);
  if (existsSync(file)) throw new Error("已留存有效响应。复核使用已保存结果。");
  const env = parseEnv(readFileSync(envPath, "utf8"));
  const scenarioIds = strictJson ? experiment.scenarios.map(({ id }) => id) : undefined;
  const { endpoint, token, body } = makeProviderRequest(provider, experiment.messages, env, scenarioIds);
  const started = performance.now();
  let response;
  try {
    response = await fetch(endpoint, { method: "POST", redirect: "error", signal: AbortSignal.timeout(75_000),
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch (error) {
    const details = publicCode(error?.cause?.code) ?? publicCode(error?.name);
    throw new Error(`请求未收到 HTTP 响应${details ? `（${details}）` : ""}。`);
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const code = publicCode(payload?.error?.code ?? payload?.error?.type ?? payload?.code);
    throw new Error(`服务返回 HTTP ${response.status}${code ? `（${code}）` : ""}。`);
  }
  const choice = payload?.choices?.[0];
  if (choice?.finish_reason !== "stop") throw new Error(`服务未完整作答（${publicCode(choice?.finish_reason) ?? "缺少状态"}）。`);
  const result = {
    provider,
    requestedModel: body.model,
    returnedModel: publicCode(payload.model),
    inputTokens: numericUsage(payload.usage?.prompt_tokens),
    outputTokens: numericUsage(payload.usage?.completion_tokens),
    elapsedMs: Math.round(performance.now() - started),
    promptVersion: promptVersion(experiment),
    responseFormat: body.response_format.type,
    rows: parseExperimentOutput(choice.message?.content, experiment.scenarios),
  };
  writeFileSync(file, `${JSON.stringify(result, null, 2)}\n`, { flag: "wx" });
  console.log(`${provider} 返回 ${result.returnedModel ?? "未报告模型"}，${result.rows.length} 个场景。`);
}

async function analyze(experiment) {
  const { createN5Segmenter } = await import("../src/content/n5-segmentation.ts");
  const segment = await createN5Segmenter({ knowledgePoints: [],
    vocabularySkeleton: experiment.words.map((word) => ({ ...word, levels: ["N5"] })) });
  const expectedVersion = promptVersion(experiment);
  const report = providers.map((provider) => {
    const result = readJson(`${provider}.json`);
    if (result.provider !== provider || result.promptVersion !== expectedVersion) {
      throw new Error(`${provider} 的记录与当前固定输入不一致。`);
    }
    const input = JSON.stringify({ rows: result.rows });
    const rows = parseExperimentOutput(input, experiment.scenarios).map(({ id, lines }) => ({
      id, lines: lines.map((text) => ({ text, tokens: segment(text)
        .filter(({ status }) => status !== "function" && status !== "punctuation")
        .map(({ surface, lemma, status, candidateForms }) => ({ surface, lemma, status,
          ...(status === "reading" && { candidateForms }) })) })),
    }));
    const counts = { listed: 0, reading: 0, outside: 0, unknown: 0 };
    for (const row of rows) for (const { tokens } of row.lines) for (const { status } of tokens) counts[status]++;
    return { provider, responseFormat: result.responseFormat ?? "json_object", counts, rows };
  });
  console.log(JSON.stringify(report, null, 2));
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [action, argument, ...extra] = process.argv.slice(2);
  try {
    const experiment = buildExperiment();
    if (action === "analyze" && !argument) await analyze(experiment);
    else if (providers.includes(action) && argument && (!extra.length || (extra.length === 1 && extra[0] === "--strict-json"))) {
      await sendOnce(action, argument, experiment, extra.length > 0);
    } else {
      throw new Error(`使用 node tools/run-n5-generation-experiment.mjs [${providers.join("|")}] <已有的 .env 路径> [--strict-json]，或使用 analyze 离线复核。`);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : "实验未完成。");
    process.exitCode = 1;
  }
}
