export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NEXT_PHASE === "phase-production-build") return;

  const n5Directory = process.env.CURVE_N5_CONTENT_DIR;
  if (n5Directory && process.env.CURVE_CONTENT_SCOPE === "trial") {
    try {
      const { mountedN5Manifest } = await import("./content/n5-mounted-content.ts");
      mountedN5Manifest(n5Directory);
    } catch (error) {
      console.error("启动时无法校验 N5 挂载内容。", error);
    }
  }
  if (process.env.NODE_ENV !== "production" && process.env.CURVE_ADVANCED_CONTENT_DB) {
    try {
      const { getAdvancedCourseLevels } = await import("./content/advanced-course.ts");
      getAdvancedCourseLevels();
    } catch (error) {
      console.error("启动时无法校验高级开发课程。", error);
    }
  }

  const { startRegularMaterialRecovery } = await import("./server/regular-material.ts");
  startRegularMaterialRecovery();
}
