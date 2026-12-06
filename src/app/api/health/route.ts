import { getN3CoursePackage } from "../../../content/n3-course.ts";
import { getAdvancedCourseLevels } from "../../../content/advanced-course.ts";
import { getDatabase } from "../../../server/database.ts";
import { getLearningCycle } from "../../../server/learning.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };

export function GET() {
  try {
    getN3CoursePackage();
    getAdvancedCourseLevels();
    getLearningCycle();
    getDatabase().prepare("SELECT 1").get();
    return Response.json({ status: "ok" }, { headers });
  } catch (error) {
    console.error("Curve readiness check failed", error);
    return Response.json({ status: "unavailable" }, { status: 503, headers });
  }
}
