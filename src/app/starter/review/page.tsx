import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { trialContentEnabled } from "../../../content/release-scope.ts";
import { LearningApp } from "../../learning-app.tsx";

export const metadata: Metadata = { title: "起步课词汇复习 · Curve" };
export const dynamic = "force-dynamic";

export default function StarterReviewPage() {
  if (!trialContentEnabled()) notFound();
  return <LearningApp screen="starter-review" />;
}
