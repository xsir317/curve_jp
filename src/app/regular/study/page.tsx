import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getN5StudyService } from "../../../server/n5-study.ts";
import { configuredRegularMaterial } from "../../../server/regular-material.ts";
import { N5StudyView } from "./view.tsx";

export const metadata: Metadata = { title: "N5 日课 · Curve" };
export const dynamic = "force-dynamic";

export default function N5StudyPage() {
  if (!getN5StudyService()) notFound();
  return <N5StudyView readingEnabled={Boolean(configuredRegularMaterial())} />;
}
