import { legacyKanaAudioPath } from "../content/release-scope.ts";

export function audioAssetId(source: string): string {
  return legacyKanaAudioPath(source.split("?", 1)[0].replace(/^\//u, ""));
}
