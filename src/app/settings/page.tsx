import type { Metadata } from "next";
import { getAdvancedCourseLevels } from "../../content/advanced-course.ts";
import { LearningApp } from "../learning-app.tsx";

export const metadata: Metadata = { title: "学习设置 · Curve" };

export default function SettingsPage() {
  return <LearningApp screen="settings" advancedLevels={getAdvancedCourseLevels()} />;
}
