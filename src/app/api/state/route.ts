import { NextRequest, NextResponse } from "next/server";
import { getWorkspaceState, getVersions, runInTransaction } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Conditional polls avoid rebuilding the graph and chat when the workspace is idle. */
export async function GET(req: NextRequest) {
  try {
    return runInTransaction(() => {
      const tag = `"baton-${getVersions().state}"`;
      const headers = { ETag: tag, "Cache-Control": "private, no-cache" };
      if (req.headers.get("if-none-match") === tag) {
        return new NextResponse(null, { status: 304, headers });
      }
      return NextResponse.json(getWorkspaceState(), { headers });
    });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Failed to load state" }, {status: 500});
  }
}
