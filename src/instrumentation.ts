export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NEXT_PHASE === "phase-production-build") return;

  const { checkCourseContent } = await import("./content/course-readiness.ts");
  try {
    checkCourseContent();
  } catch (error) {
    // Let the health route report 503 rather than Next's generic instrumentation error page.
    console.error("Curve 启动课程检查失败。", error);
    return;
  }

  const { startRegularMaterialRecovery } = await import("./server/regular-material.ts");
  startRegularMaterialRecovery();
}
