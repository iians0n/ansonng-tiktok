import { NextRequest, NextResponse } from "next/server";
import { resetWorkspace } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    let seedProfile: "real_repos" | "empty" = "real_repos";
    try {
      const body = (await req.json()) as { seedProfile?: string };
      if (body?.seedProfile === "empty") {
        seedProfile = "empty";
      }
    } catch {
      // Allow empty POST body defaulting to real_repos
    }

    resetWorkspace(seedProfile);
    return NextResponse.json({ status: "ok", seedProfile });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Reset failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
