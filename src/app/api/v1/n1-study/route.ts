import { getFormalStudyServices } from "../../../../server/formal-study-services.ts";
import { courseStudyHandlers } from "../course-study-handlers.ts";

export const runtime = "nodejs";

export const { GET, POST } = courseStudyHandlers("N1", () => getFormalStudyServices().n1, undefined, () => getFormalStudyServices().review);
