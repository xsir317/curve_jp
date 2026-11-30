import { dirname, resolve } from "node:path";
import { backupDatabase, restoreDatabase } from "./backup.ts";

try {
  const [operation, ...paths] = process.argv.slice(2);
  const database = resolve(process.env.CURVE_DB_PATH || "data/curve.sqlite");
  const directories = [resolve("data"), dirname(database)];

  if (operation === "backup" && paths.length === 1 && paths[0]) {
    console.log(await backupDatabase(database, paths[0], directories));
  } else if (operation === "restore" && paths.length === 2 && paths.every(Boolean)) {
    console.log(await restoreDatabase(paths[0], paths[1], directories));
  } else {
    throw new Error("使用 npm run db:backup -- <目标文件> 或 npm run db:restore -- <备份文件> <目标空路径>");
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
