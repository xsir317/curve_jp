import type { Metadata } from "next";
import { LearningApp } from "../learning-app.tsx";

export const metadata: Metadata = { title: "起步期课程 · Curve" };

export default function StarterPage() {
  return <LearningApp screen="starter" />;
}
