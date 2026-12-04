import { getFormalStudyServices } from "../../../../server/formal-study-services.ts";
import { courseStudyHandlers } from "../course-study-handlers.ts";

export const runtime = "nodejs";

export const { GET, POST } = courseStudyHandlers("N3", () => getFormalStudyServices().n3, undefined, () => getFormalStudyServices().review);
