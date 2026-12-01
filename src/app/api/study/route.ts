import { kanaStudyHandlers } from "./handler.ts";

export const runtime = "nodejs";
export const { GET, POST } = kanaStudyHandlers("hiragana");
