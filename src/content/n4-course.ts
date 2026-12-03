import { readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { z } from "zod";
import { N4CourseSchema } from "../domain/n4-study.ts";
import { trialContentEnabled } from "./release-scope.ts";

export const N4AudioDigest = z.string().regex(/^[a-f0-9]{64}$/u);
export const N4CoursePackage = z.strictObject({
  format: z.literal(1),
  course: N4CourseSchema,
  audio: z.record(z.string(), N4AudioDigest),
});

let cached: { file: string; stat: string; data: z.infer<typeof N4CoursePackage> } | undefined;

export function getN4CoursePackage() {
  const folder = process.env.CURVE_N4_CONTENT_DIR?.trim();
  if (!folder || !trialContentEnabled()) return null;
  const root = realpathSync(resolve(folder));
  const file = join(root, "course.json");
  const { mtimeMs, ctimeMs, ino, size } = statSync(file);
  const stat = `${mtimeMs}:${ctimeMs}:${ino}:${size}`;
  if (cached?.file !== file || cached.stat !== stat) {
    const data = N4CoursePackage.parse(JSON.parse(readFileSync(file, "utf8")));
    cached = { file, stat, data };
  }
  return { root, ...cached.data };
}

export function getN4Course() {
  return getN4CoursePackage()?.course ?? null;
}

export function getN4AudioPath(reference: string, revision?: string): string | null {
  const pkg = getN4CoursePackage();
  if (!pkg) return null;
  const digest = revision ?? (Object.hasOwn(pkg.audio, reference) ? pkg.audio[reference] : undefined);
  if (!N4AudioDigest.safeParse(digest).success) return null;
  try {
    const file = realpathSync(join(pkg.root, "audio", `${digest}.mp3`));
    const location = relative(pkg.root, file);
    if (!location || isAbsolute(location) || location === ".." || location.startsWith(`..${sep}`) || !statSync(file).isFile()) return null;
    return file;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return null;
    throw error;
  }
}
