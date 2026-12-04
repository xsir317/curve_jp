import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { getN3Course } from "../../content/n3-course.ts";
import { accounts, sessionToken } from "../../server/http.ts";
import { CourseStudyView } from "../course-study-view.tsx";

export const metadata: Metadata = { title: "N3 文字课程 · Curve" };
export const dynamic = "force-dynamic";

export default async function N3Page() {
  if (!getN3Course()) notFound();
  const request = new Request("http://localhost", { headers: await headers() });
  if (!accounts().getSession(sessionToken(request))?.profile) redirect("/");
  return <CourseStudyView level="N3" />;
}
