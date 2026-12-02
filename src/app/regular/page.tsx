import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LearningApp } from "../learning-app.tsx";

export const metadata: Metadata = { title: "常规期听读 · Curve" };
export const dynamic = "force-dynamic";

export default function RegularMaterialPage() {
  if (process.env.CURVE_REGULAR_MATERIAL !== "1") notFound();
  return <LearningApp screen="regular" />;
}
