import type { Metadata } from "next";
import { AdvancedStudyPage } from "../advanced-study-page.tsx";

export const metadata: Metadata = { title: "N1 文字课程 · Curve" };
export const dynamic = "force-dynamic";

export default function N1Page() {
  return <AdvancedStudyPage level="N1" />;
}
