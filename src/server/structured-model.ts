import { z, type ZodType } from "zod";

type StructuredRequest<T> = { name: string; schema: ZodType<T>; system: string; prompt: string };
export type StructuredModel = {
  readonly modelId?: string;
  generate<T>(request: StructuredRequest<T>): Promise<T>;
};

const workspaceHost = /^llm-[a-z0-9]+\.cn-beijing\.maas\.aliyuncs\.com$/u;
const requestLimit = 64 * 1024;
const responseLimit = 256 * 1024;
const timeoutMs = 75_000;

const CompletedReply = z.object({
  choices: z.array(z.object({
    finish_reason: z.literal("stop"),
    message: z.object({ content: z.string(), refusal: z.null().optional() }),
  })).length(1),
});

function parseReplyJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("百炼返回了无效的 JSON。");
  }
}

function cancelBody(body: ReadableStream<Uint8Array> | null) {
  void body?.cancel().catch(() => {});
}

async function readReply(response: Response, signal: AbortSignal) {
  if (Number(response.headers.get("content-length")) > responseLimit) {
    cancelBody(response.body);
    throw new Error("百炼响应过长。");
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error("百炼返回了空响应。");

  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read().catch(() => {
        throw new Error(signal.aborted ? "百炼请求超时。" : "无法读取百炼响应。");
      });
      if (done) break;
      size += value.byteLength;
      if (size > responseLimit) {
        void reader.cancel().catch(() => {});
        throw new Error("百炼响应过长。");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks, size));
  } catch {
    throw new Error("百炼返回了无效的文本编码。");
  }
}

export function createStructuredModel(env: Record<string, string | undefined> = process.env, fetcher = fetch): StructuredModel | null {
  const { DASHSCOPE_HOST: host, DASHSCOPE_API_KEY: key } = env;
  const model = env.DASHSCOPE_MODEL?.trim() || "qwen4-max";
  if (!host || !workspaceHost.test(host) || !key || /\s/u.test(key) || /\s/u.test(model)) return null;
  const endpoint = `https://${host}/compatible-mode/v1/chat/completions`;

  return {
    modelId: model,
    async generate<T>({ name, schema, system, prompt }: StructuredRequest<T>): Promise<T> {
      if (!/^[A-Za-z0-9_-]{1,64}$/u.test(name)) throw new Error("百炼 JSON Schema 名称无效。");
      let jsonSchema: object;
      try {
        jsonSchema = z.toJSONSchema(schema, { target: "draft-2020-12", io: "input" });
      } catch {
        throw new Error("请求结构无法表示为百炼 JSON Schema。");
      }
      const body = JSON.stringify({
        model,
        enable_thinking: false,
        stream: false,
        max_tokens: 2_200,
        temperature: 0.3,
        messages: [{ role: "system", content: system }, { role: "user", content: prompt }],
        response_format: { type: "json_schema", json_schema: { name, strict: true, schema: jsonSchema } },
      });
      if (Buffer.byteLength(body) > requestLimit) throw new Error("百炼结构化请求过长。");

      const signal = AbortSignal.timeout(timeoutMs);
      let response: Response;
      try {
        response = await fetcher(endpoint, {
          method: "POST",
          redirect: "error",
          cache: "no-store",
          signal,
          headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
          body,
        });
      } catch {
        throw new Error(signal.aborted ? "百炼请求超时。" : "无法连接百炼。");
      }
      if (!response.ok) {
        cancelBody(response.body);
        throw new Error(`百炼结构化请求失败（HTTP ${response.status}）。`);
      }
      const reply = CompletedReply.safeParse(parseReplyJson(await readReply(response, signal)));
      if (!reply.success) throw new Error("百炼返回的结果未完整生成。");
      const content = parseReplyJson(reply.data.choices[0].message.content);
      const result = await schema.safeParseAsync(content).catch(() => undefined);
      if (!result?.success) throw new Error("百炼返回的数据未通过校验。");
      return result.data;
    },
  };
}
