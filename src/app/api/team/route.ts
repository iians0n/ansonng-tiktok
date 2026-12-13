import { NextRequest, NextResponse } from "next/server";
import { getVersions } from "@/lib/db";
import { chatWithTeam, getTeamSnapshot, joinTeam } from "@/lib/team";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const tag = `"baton-team-${getVersions().state}"`;
    const headers = { ETag: tag, "Cache-Control": "private, no-cache" };
    if (req.headers.get("if-none-match") === tag)
      return new NextResponse(null, { status: 304, headers });
    const snapshot = getTeamSnapshot();
    return NextResponse.json(snapshot, { headers });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load team state." },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
  }
  try {
    if (body?.action === "join") {
      if (typeof body.name !== "string" || typeof body.team !== "string")
        return NextResponse.json({ error: "name and team are required strings." }, { status: 400 });
      return NextResponse.json(joinTeam({ name: body.name, team: body.team }));
    }
    if (body?.action === "chat") {
      if (typeof body.name !== "string" || typeof body.message !== "string")
        return NextResponse.json({ error: "name and message are required strings." }, { status: 400 });
      if (body.requestId !== undefined && typeof body.requestId !== "string")
        return NextResponse.json({ error: "requestId must be a string." }, { status: 400 });
      if (body.mode !== undefined && body.mode !== "live" && body.mode !== "replay")
        return NextResponse.json({ error: "mode must be 'live' or 'replay'." }, { status: 400 });
      return NextResponse.json(
        await chatWithTeam({
          name: body.name,
          message: body.message,
          requestId: body.requestId as string | undefined,
          mode: body.mode as "live" | "replay" | undefined,
        }),
      );
    }
    return NextResponse.json({ error: "action must be 'join' or 'chat'." }, { status: 400 });
  } catch (err) {
    const error = err instanceof Error ? err.message : "Team operation failed.";
    const status =
      typeof err === "object" && err && "status" in err && typeof err.status === "number"
        ? err.status
        : 500;
    return NextResponse.json({ error }, { status });
  }
}
