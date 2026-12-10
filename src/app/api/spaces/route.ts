import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { listSpaces, saveSpace } from "@/lib/db";
import type { Space } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json({ spaces: listSpaces() });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to load spaces";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    let body: { name?: unknown; description?: unknown; pinned?: unknown };
    try {
      body = (await req.json()) as typeof body;
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      );
    }

    if (!body || typeof body.name !== "string" || !body.name.trim()) {
      return NextResponse.json(
        { error: "Space name (non-empty string) is required." },
        { status: 400 }
      );
    }

    const cleanName = body.name.trim().slice(0, 60);
    const slug =
      cleanName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "") || crypto.randomBytes(3).toString("hex");

    const space: Space = {
      id: `space-${slug}-${crypto.randomBytes(2).toString("hex")}`,
      name: cleanName,
      description:
        typeof body.description === "string" && body.description.trim()
          ? body.description.trim().slice(0, 200)
          : `Collaborative human + agent Space for ${cleanName}.`,
      kind: "channel",
      pinned: Boolean(body.pinned),
      visibility: "Team",
      createdAt: new Date().toISOString(),
    };

    saveSpace(space);
    return NextResponse.json({ space });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to create space";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
