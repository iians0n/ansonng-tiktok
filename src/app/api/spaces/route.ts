/**
 * ============================================================================
 * FILE: src/app/api/spaces/route.ts
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Collaborative Spaces directory API. `GET` lists all Spaces stored in
 *   SQLite (default `#space-checkout`, `#space-brain`, plus user-created
 *   channels). `POST` creates and persists a new `"channel"` Space with a
 *   collision-resistant slugified ID (`space-<slug>-<hex>`).
 *
 * HTTP CONTRACT / EXPORTS:
 *   - `GET /api/spaces`:
 *     - Response `200`: `{ spaces: Space[] }`.
 *     - Response `500`: `{ error: string }`.
 *   - `POST /api/spaces`:
 *     - Request JSON: `{ name: string, description?: string, pinned?: boolean }`.
 *     - Response `200`: `{ space: Space }`.
 *     - Response `400`: invalid JSON or empty `name`.
 *     - Response `500`: unexpected DB failure.
 *
 * WHEN TO TOUCH THIS FILE:
 *   - Supporting custom Space `kind` / `visibility` options, renaming, or
 *     pinning/archiving Spaces via this collection endpoint.
 *
 * WHEN NOT TO TOUCH THIS FILE:
 *   - Posting messages or replies inside a Space — use
 *     `src/app/api/spaces/messages/route.ts` and
 *     `src/app/api/spaces/messages/[id]/replies/route.ts`.
 *   - Changing the seeded default Spaces (`space-checkout`, `space-brain`) —
 *     edit `src/lib/seed-data.ts` and `src/lib/db.ts`.
 *
 * CALLED BY / DEPENDENCIES:
 *   - Called by `src/components/BatonApp.tsx` (`handleCreateSpace` in the
 *     Spaces sidebar).
 *   - Depends on `listSpaces` and `saveSpace` from `src/lib/db.ts`.
 * ============================================================================
 */

import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { listSpaces, saveSpace } from "@/lib/db";
import type { Space } from "@/lib/types";

// Always query/write live SQLite Spaces without static route caching.
export const dynamic = "force-dynamic";

/**
 * GET /api/spaces
 * Returns all collaborative Spaces ordered by SQLite storage helper.
 */
export async function GET() {
  try {
    return NextResponse.json({ spaces: listSpaces() });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to load spaces";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/**
 * POST /api/spaces
 * Validates a Space name, constructs a unique `space-<slug>-<hex>` ID, and
 * persists the new team channel Space in SQLite.
 */
export async function POST(req: NextRequest) {
  try {
    // 1. Parse JSON body and enforce non-empty `name`.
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

    // 2. Sanitize display name (max 60 chars) and generate a random-suffixed slug ID.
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

    // 3. Persist the Space row in SQLite and return it to the caller.
    saveSpace(space);
    return NextResponse.json({ space });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to create space";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
