import { json, route } from "../../../../server/http.ts";
import { getKanaChart } from "../../../../server/kana-chart.ts";

export const runtime = "nodejs";

export const GET = route(() => json(getKanaChart()));
