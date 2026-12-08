import { NextResponse } from "next/server";
import { getWorkspaceState } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const state = getWorkspaceState();
    return NextResponse.json(state);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load state";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
