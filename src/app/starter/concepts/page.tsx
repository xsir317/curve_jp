import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { trialContentEnabled } from "../../../content/release-scope.ts";
import { StarterConceptsView } from "../../starter-concepts-view.tsx";

export const metadata: Metadata = { title: "起步概念手册 · Curve" };
export const dynamic = "force-dynamic";

export default function StarterConceptsPage() {
  if (!trialContentEnabled()) notFound();
  return <StarterConceptsView />;
}
