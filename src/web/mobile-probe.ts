import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import ts from "typescript";

const readAsset = (path: string) => readFileSync(new URL(path, import.meta.url));

function browserScript(path: string): Buffer {
  const { outputText } = ts.transpileModule(readAsset(path).toString("utf8"), {
    fileName: path,
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2019,
      rewriteRelativeImportExtensions: true,
    },
  });
  return Buffer.from(outputText.replace('from "wanakana"', 'from "/vendor/wanakana.js"'));
}

function parseRange(header: string, length: number) {
  const bounds = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!bounds || (!bounds[1] && !bounds[2])) return;

  const start = bounds[1] ? Number(bounds[1]) : Math.max(0, length - Number(bounds[2]));
  const end = bounds[1] && bounds[2] ? Math.min(length - 1, Number(bounds[2])) : length - 1;
  if (start > end || start >= length) return;
  return { start, end };
}

export function createMobileProbeServer() {
  const require = createRequire(import.meta.url);
  const wanakanaRoot = dirname(require.resolve("wanakana/package.json"));
  const javascript = "text/javascript; charset=utf-8";
  const audio = "audio/mpeg";
  const assets = new Map<string, { body: Buffer; type: string }>([
    ["/", { body: readAsset("./mobile-probe/index.html"), type: "text/html; charset=utf-8" }],
    ["/mobile.css", { body: readAsset("./mobile-probe/styles.css"), type: "text/css; charset=utf-8" }],
    ["/mobile.js", { body: browserScript("./mobile-probe/client.ts"), type: javascript }],
    ["/japanese-input.js", { body: browserScript("./japanese-input.ts"), type: javascript }],
    ["/vendor/wanakana.js", { body: readFileSync(join(wanakanaRoot, "esm/index.js")), type: javascript }],
    ["/audio/short.mp3", { body: readAsset("../../content/audio/kana/kd.vowel_length.01.1.mp3"), type: audio }],
    ["/audio/long.mp3", { body: readAsset("../../content/audio/kana/kd.vowel_length.01.2.mp3"), type: audio }],
  ]);

  return createServer((request, response) => {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return response.writeHead(405, { Allow: "GET, HEAD" }).end();
    }

    const asset = assets.get(request.url?.split("?")[0] ?? "/");
    if (!asset) return response.writeHead(404).end();

    let body = asset.body;
    let status = 200;
    response.setHeader("Content-Type", asset.type);
    response.setHeader("Cache-Control", "no-store");
    if (asset.type === audio) {
      response.setHeader("Accept-Ranges", "bytes");
      if (request.headers.range) {
        const range = parseRange(request.headers.range, body.length);
        if (!range) {
          return response.writeHead(416, { "Content-Range": `bytes */${body.length}` }).end();
        }
        response.setHeader("Content-Range", `bytes ${range.start}-${range.end}/${body.length}`);
        body = body.subarray(range.start, range.end + 1);
        status = 206;
      }
    }

    response.setHeader("Content-Length", body.length);
    response.writeHead(status).end(request.method === "HEAD" ? undefined : body);
  });
}

if (import.meta.main) {
  createMobileProbeServer().listen(4173, "0.0.0.0", () => {
    console.log("手机兼容实测页 http://localhost:4173/");
  });
}
