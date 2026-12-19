import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { verifyN5AudioPackage, writeN5AudioPackage } from "../src/content/n5-audio-package.ts";
import { readApprovedN5TextRows } from "./build-n5-content-review.mjs";
import { materializeN5TeachingPackage } from "./materialize-n5-teaching-package.ts";

const [, , baseline, staging, output] = process.argv;
assert.ok(baseline && staging && output, "需要 r8 基线、全新中间目录、全新输出目录");
const manifest = verifyN5AudioPackage(baseline);
assert.equal(manifest.database.sha256, "21d01f5d6060ee0fe7c3fbba0fcbda1fa385a20ea0252c6d8b030987eb0f923a");
const db = new DatabaseSync(resolve(baseline, manifest.database.file), { readOnly: true });
const recordings = new Map();
const local = (path) => relative(process.cwd(), path).split(sep).join("/");
try {
  for (const entry of db.prepare("SELECT payload FROM reviewed_content_records WHERE kind='audio' ORDER BY rowid").all()) {
    const { asset, recording, review } = JSON.parse(String(entry.payload));
    recordings.set(asset.id, { id: asset.id, number: asset.number, source: asset.text, reading: asset.reading,
      sha256: recording.sha256, relativePath: local(resolve(baseline, recording.path)), voice: recording.voice,
      note: review.note, approval: review.approval });
  }
} finally { db.close(); }
assert.equal(recordings.size, 882);
const archive = "content-archive/n5/starter-20261219";
const changes = JSON.parse(readFileSync(archive + "/review.json", "utf8"));
assert.deepEqual(changes.map(x => x.id), ["04", "11", "17", "34"].map(n => "s.n5.m2." + n + ".practice"));
for (const clip of changes) {
  assert.equal(clip.status, "approved");
  const number = clip.id === "s.n5.m2.34.practice" ? "883" : recordings.get(clip.id).number;
  recordings.set(clip.id, { id: clip.id, number, source: clip.text, reading: clip.reading,
    sha256: clip.sha256, relativePath: archive + "/" + clip.id + ".mp3", voice: clip.voice,
    note: clip.note, approval: { method: "individual" } });
}
assert.equal(recordings.size, 883);
writeN5AudioPackage({ directory: staging, audioRoot: process.cwd(), rows: readApprovedN5TextRows({ includeAudio: true }),
  recordings: [...recordings.values()] });
console.log(materializeN5TeachingPackage(staging, output));
