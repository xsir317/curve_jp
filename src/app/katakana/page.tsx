import type { Metadata } from "next";
import { LearningApp } from "../learning-app.tsx";

export const metadata: Metadata = { title: "片假名 · Curve" };

export default function KatakanaPage() {
  return <LearningApp screen="katakana" />;
}
