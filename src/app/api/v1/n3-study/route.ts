import { getN3StudyService } from "../../../../server/n3-study.ts";
import { courseStudyHandlers } from "../course-study-handlers.ts";

export const runtime = "nodejs";

export const { GET, POST } = courseStudyHandlers("N3", getN3StudyService);
