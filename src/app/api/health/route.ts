import { checkCourseContent } from "../../../content/course-readiness.ts";
import { getDatabase } from "../../../server/database.ts";
import { getLearningCycle } from "../../../server/learning.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };

export function GET() {
  try {
    checkCourseContent();
    getLearningCycle();
    getDatabase().prepare("SELECT 1").get();
    return Response.json({ status: "ok" }, { headers });
  } catch (error) {
    console.error("Curve readiness check failed", error);
    return Response.json({ status: "unavailable" }, { status: 503, headers });
  }
}
