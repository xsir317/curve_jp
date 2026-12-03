export async function requestApi<Result>(
  path: `/${string}`,
  data?: object,
  signal?: AbortSignal,
): Promise<Result> {
  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, data === undefined
      ? { cache: "no-store", signal }
      : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data), signal });
  } catch (cause) {
    if (signal?.aborted) throw cause;
    throw new Error("连接失败。请检查网络后再试一次。", { cause });
  }

  const result: unknown = await response.json().catch(() => null);
  if (!response.ok || result === null) {
    const error = result && typeof result === "object" && "error" in result ? result.error : null;
    throw new Error(typeof error === "string" ? error : "服务暂时无法响应，请稍后再试。");
  }
  return result as Result;
}
