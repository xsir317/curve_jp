import type { Metadata } from "next";
import { LearningApp } from "../learning-app.tsx";

export const metadata: Metadata = { title: "学习进度 · Curve" };

export default function ProgressPage() {
  return <LearningApp screen="progress" />;
}
