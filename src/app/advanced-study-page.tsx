import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { getAdvancedFormalStudyCourse } from "../content/advanced-course.ts";
import { accounts, sessionToken } from "../server/http.ts";
import { CourseStudyView } from "./course-study-view.tsx";

export async function AdvancedStudyPage({ level }: { level: "N2" | "N1" }) {
  if (!getAdvancedFormalStudyCourse(level)) notFound();
  const request = new Request("http://localhost", { headers: await headers() });
  if (!accounts().getSession(sessionToken(request))?.profile) redirect("/");
  return <CourseStudyView level={level} />;
}
