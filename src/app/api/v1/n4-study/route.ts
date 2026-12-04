import { getN4StudyService, lockedN4Study } from "../../../../server/n4-study.ts";
import { courseStudyHandlers } from "../course-study-handlers.ts";

export const runtime = "nodejs";

export const { GET, POST } = courseStudyHandlers("N4", getN4StudyService, lockedN4Study);
