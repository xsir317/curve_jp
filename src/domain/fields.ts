import { z } from "zod";

export const NonBlankText = z.string().regex(/\S/u, "不可为空白");
