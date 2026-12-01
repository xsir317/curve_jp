import { kanaStudyHandlers } from "../study/handler.ts";

export const runtime = "nodejs";
export const { GET, POST } = kanaStudyHandlers("katakana");
