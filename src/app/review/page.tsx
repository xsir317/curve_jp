import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { accounts, sessionToken } from "../../server/http.ts";
import { CourseStudyView } from "../course-study-view.tsx";

export const metadata: Metadata = { title: "今日复习 · Curve" };
export const dynamic = "force-dynamic";

export default async function FormalReviewPage() {
  const request = new Request("http://localhost", { headers: await headers() });
  if (!accounts().getSession(sessionToken(request))?.profile) redirect("/");
  return <CourseStudyView level="review" />;
}
