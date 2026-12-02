import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { getFixedListening } from "../../../server/fixed-listening.ts";
import { accounts, sessionToken } from "../../../server/http.ts";
import { FixedListeningLibrary } from "./view.tsx";

export const metadata: Metadata = { title: "固定听力 · Curve" };
export const dynamic = "force-dynamic";

export default async function FixedListeningPage() {
  const listening = getFixedListening();
  if (!listening) notFound();
  const session = accounts().getSession(sessionToken(new Request("http://localhost", { headers: await headers() })));
  if (!session?.profile) redirect("/");
  const state = listening.view(session.userId);
  if (!state.eligible) notFound();
  return <FixedListeningLibrary initial={state.materials} />;
}
