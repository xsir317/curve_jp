import { getAdvancedCourseLevels } from "../content/advanced-course.ts";
import { LearningApp } from "./learning-app.tsx";

export default function Page() {
  return <LearningApp screen="today" advancedLevels={getAdvancedCourseLevels()} />;
}
