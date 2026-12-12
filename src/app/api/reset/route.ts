import { NextRequest, NextResponse } from "next/server";
import { resetWorkspace } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const seedProfile = body?.seedProfile;
  if (seedProfile !== "real_repos" && seedProfile !== "empty") {
    return NextResponse.json({error: 'Choose a seedProfile of "real_repos" or "empty".'}, {status: 400});
  }
  try {
    resetWorkspace(seedProfile);
    return NextResponse.json({ status: "ok", seedProfile });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Reset failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
