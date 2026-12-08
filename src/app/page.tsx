import { getAdvancedCourseLevels } from "../content/advanced-course.ts";
import { LearningApp } from "./learning-app.tsx";

export const dynamic = "force-dynamic";

export default function Page() {
  return <LearningApp screen="today" advancedLevels={getAdvancedCourseLevels()} />;
}
