import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { trialContentEnabled } from "../../../content/release-scope.ts";
import { wordPracticeDimensions } from "../../../domain/study.ts";
import { LearningApp } from "../../learning-app.tsx";

export const metadata: Metadata = { title: "起步课复习 · Curve" };
export const dynamic = "force-dynamic";

export default async function StarterReviewPage({ searchParams }: { searchParams: Promise<{ focus?: string | string[] }> }) {
  if (!trialContentEnabled()) notFound();
  const { focus } = await searchParams;
  return <LearningApp screen="starter-review" wordFocus={wordPracticeDimensions.find((dimension) => dimension === focus)} />;
}
