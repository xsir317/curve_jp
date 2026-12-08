import type { Metadata } from "next";
import { getAdvancedCourseLevels } from "../../content/advanced-course.ts";
import type { FormalStudyLevel } from "../../domain/formal-study.ts";
import { getN3StudyService } from "../../server/n3-study.ts";
import { getN4StudyService } from "../../server/n4-study.ts";
import { getN5StudyService } from "../../server/n5-study.ts";
import { LearningApp } from "../learning-app.tsx";

export const metadata: Metadata = { title: "学习设置 · Curve" };
export const dynamic = "force-dynamic";

export default function SettingsPage() {
  const advanced = getAdvancedCourseLevels();
  const supplemental: FormalStudyLevel[] = [...advanced];
  if (getN5StudyService()) supplemental.push("N5");
  if (getN4StudyService()) supplemental.push("N4");
  if (getN3StudyService()) supplemental.push("N3");
  return <LearningApp screen="settings" advancedLevels={advanced} availableSupplements={supplemental} />;
}
