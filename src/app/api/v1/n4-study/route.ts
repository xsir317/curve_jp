import { getFormalStudyServices } from "../../../../server/formal-study-services.ts";
import { lockedN4Study } from "../../../../server/n4-study.ts";
import { courseStudyHandlers } from "../course-study-handlers.ts";

export const runtime = "nodejs";

export const { GET, POST } = courseStudyHandlers("N4", () => getFormalStudyServices().n4, lockedN4Study, () => getFormalStudyServices().review);
