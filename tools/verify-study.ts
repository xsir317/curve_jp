import { spawn } from "node:child_process";
import { statSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { verifyTestSummary } from "./study-rehearsal.ts";

const { positionals: [directory, ...selected], values } = parseArgs({
  allowPositionals: true, options: { baseline: { type: "string" }, "n3-baseline": { type: "string" } },
});
if (!directory) throw new Error("用法：npm run verify:study -- <课包根目录> [test n5 n4 formal advanced] [--baseline=<高级旧库>] [--n3-baseline=<N3 旧包>]");
const root = resolve(directory);
const n5 = join(root, "n5");
const n4 = join(root, "n4");
const n3 = join(root, "n3");
const advanced = join(root, "advanced.sqlite");
const baseline = values.baseline && resolve(values.baseline);
type Job = { args: string[]; files: string[]; env?: NodeJS.ProcessEnv };
const jobs = new Map<string, Job>([
  ["test", { args: ["--test", "--test-reporter=spec", "tests/*.test.ts"], files: [n5, n4],
    env: { CURVE_N5_CURRICULUM_CHECK_DIR: n5, CURVE_N4_MEDIA_CHECK_DIR: n4 } }],
  ["n5", { args: ["tools/rehearse-n5-study.ts", n5], files: [n5] }],
  ["n4", { args: ["tools/rehearse-n4-study.ts", n5], files: [n5, n4], env: { CURVE_N4_CONTENT_DIR: n4 } }],
  ["formal", { args: ["tools/rehearse-formal-study.ts"], files: [n5, n4, n3],
    env: { NODE_ENV: "production", CURVE_REGULAR_MATERIAL: "1", CURVE_N5_CONTENT_DIR: n5,
      CURVE_N4_CONTENT_DIR: n4, CURVE_N3_CONTENT_DIR: n3 } }],
  ["advanced", { args: ["tools/rehearse-advanced-study.ts", advanced, ...(baseline ? [baseline] : [])],
    files: [advanced, ...(baseline ? [baseline] : [])] }],
]);
const previousN3 = values["n3-baseline"];
if (previousN3) {
  const old = resolve(previousN3);
  jobs.set("n3-revision", { args: ["tools/rehearse-n3-question-revision.ts", old, n3],
    files: [join(old, "manifest.json"), n3] });
}
const names = selected.length ? [...new Set(selected)] : [...jobs.keys()];
if (previousN3 && !names.includes("n3-revision")) throw new Error("--n3-baseline 仅用于 n3-revision 演练");
if (baseline && !names.includes("advanced")) throw new Error("--baseline 仅用于 advanced 演练");
for (const name of names) {
  if (name === "n3-revision" && !previousN3) throw new Error("n3-revision 需要 --n3-baseline");
  const job = jobs.get(name);
  if (!job) throw new Error("未知验收项 " + name);
  for (const path of job.files) {
    const file = [n5, n4, n3].includes(path) ? join(path, "manifest.json") : path;
    if (!statSync(file, { throwIfNoEntry: false })?.isFile()) throw new Error(name + " 缺少 " + file);
  }
}

async function run(name: string, job: Job) {
  const env = { ...process.env, ...job.env, CURVE_DB_PATH: ":memory:", NO_COLOR: "1" };
  const child = spawn(process.execPath, job.args, { env, stdio: ["ignore", "pipe", "inherit"] });
  let output = "";
  child.stdout.setEncoding("utf8").on("data", chunk => {
    if (name === "test") output += chunk;
    else process.stdout.write("[" + name + "] " + chunk);
  });
  const status = await new Promise<number | null>((finish, reject) => {
    child.on("error", reject);
    child.on("close", finish);
  });
  if (name === "test") console.log(output.trim());
  if (status !== 0) throw new Error(name + " 退出状态 " + status);
  if (name === "test") verifyTestSummary(output);
  console.log("通过", name);
}

console.log("验收目录", root, "执行项", names.join(", "));
const results = await Promise.allSettled(names.map(name => run(name, jobs.get(name)!)));
for (const result of results) {
  if (result.status === "rejected") {
    console.error(result.reason);
    process.exitCode = 1;
  }
}
if (!process.exitCode) console.log("验收通过", names.join(", "));
