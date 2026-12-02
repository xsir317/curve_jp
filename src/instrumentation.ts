export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NEXT_PHASE === "phase-production-build") return;
  const { startRegularMaterialRecovery } = await import("./server/regular-material.ts");
  startRegularMaterialRecovery();
}
