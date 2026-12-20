import type { Metadata } from "next";
import { getAdvancedCourseLevels } from "../content/advanced-course.ts";
import { homeOpenGraph } from "../web/site-metadata.ts";
import { LearningApp } from "./learning-app.tsx";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { openGraph: homeOpenGraph };

export default function Page() {
  return <LearningApp screen="today" advancedLevels={getAdvancedCourseLevels()} />;
}
