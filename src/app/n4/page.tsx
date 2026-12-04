import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { getN4Course } from "../../content/n4-course.ts";
import { accounts, sessionToken } from "../../server/http.ts";
import { CourseStudyView } from "../course-study-view.tsx";

export const metadata: Metadata = { title: "N4 课程 · Curve" };
export const dynamic = "force-dynamic";

export default async function N4Page() {
  if (!getN4Course()) notFound();
  const request = new Request("http://localhost", { headers: await headers() });
  if (!accounts().getSession(sessionToken(request))?.profile) redirect("/");
  return <CourseStudyView level="N4" />;
}
