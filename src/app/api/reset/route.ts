import { NextRequest, NextResponse } from "next/server";
import { resetWorkspace } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    let seedProfile: "real_repos" | "empty" = "real_repos";
    const raw = await req.text();
    if (raw.trim().length > 0) {
      let body: { seedProfile?: unknown };
      try {
        body = JSON.parse(raw) as { seedProfile?: unknown };
      } catch {
        return NextResponse.json(
          { error: "Invalid JSON request body." },
          { status: 400 }
        );
      }
      if (body?.seedProfile === "empty") {
        seedProfile = "empty";
      } else if (
        body?.seedProfile !== undefined &&
        body.seedProfile !== "real_repos"
      ) {
        return NextResponse.json(
          { error: 'seedProfile must be "real_repos" or "empty".' },
          { status: 400 }
        );
      }
    }

    resetWorkspace(seedProfile);
    return NextResponse.json({ status: "ok", seedProfile });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Reset failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
