import { getN4Course } from "../content/n4-course.ts";
import { LearningApp } from "./learning-app.tsx";

export const dynamic = "force-dynamic";

export default function Page() {
  let n4Enabled = false;
  try {
    n4Enabled = Boolean(getN4Course());
  } catch (error) {
    console.error("无法载入 N4 课程包。", error);
  }
  return <LearningApp screen="today" n4Enabled={n4Enabled} />;
}
