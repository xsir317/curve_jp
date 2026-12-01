import { resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { exportLearnerEvents } from "./learner-event-export.ts";

const database = resolve(process.env.CURVE_DB_PATH || "data/curve.sqlite");
try {
  await pipeline(Readable.from(exportLearnerEvents(database)), process.stdout);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
