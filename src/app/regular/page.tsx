import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFixedListening } from "../../server/fixed-listening.ts";
import { accounts, sessionToken } from "../../server/http.ts";
import { LearningApp } from "../learning-app.tsx";

export const metadata: Metadata = { title: "常规期阅读 · Curve" };
export const dynamic = "force-dynamic";

export default async function RegularMaterialPage() {
  if (process.env.CURVE_REGULAR_MATERIAL !== "1") notFound();
  const listening = getFixedListening();
  const session = listening && accounts().getSession(sessionToken(new Request("http://localhost", { headers: await headers() })));
  const listeningState = session?.profile && listening?.view(session.userId);
  const showListening = listeningState && (listeningState.materials.length || listeningState.preparation?.length);
  return <>
    {Boolean(showListening) && <nav className="app-shell" style={{ minHeight: "auto", paddingInline: "1.25rem" }} aria-label="常规期活动">
      <Link className="button full" href="/regular/listening">固定听力与回放</Link>
    </nav>}
    <LearningApp screen="regular" />
  </>;
}
