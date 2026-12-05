import type { Metadata } from "next";
import { AdvancedStudyPage } from "../advanced-study-page.tsx";

export const metadata: Metadata = { title: "N2 文字课程 · Curve" };
export const dynamic = "force-dynamic";

export default function N2Page() {
  return <AdvancedStudyPage level="N2" />;
}
