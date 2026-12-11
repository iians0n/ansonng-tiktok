/**
 * ============================================================================
 * FILE: src/app/api/reset/route.ts
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Wipes the Baton SQLite database and reseeds it with a clean workspace
 *   profile. Supports either the `"real_repos"` baseline (default — seeds PM
 *   rules and default Spaces ready for real local repo onboarding) or an
 *   `"empty"` blank-slate workspace.
 *
 * HTTP CONTRACT / EXPORTS:
 *   - `POST /api/reset`:
 *     - Request (optional JSON body; empty body defaults to `"real_repos"`):
 *       `{ seedProfile?: "real_repos" | "empty" }`
 *     - Response `200`: `{ status: "ok", seedProfile: "real_repos" | "empty" }`
 *     - Response `400`: `{ error: string }` on malformed JSON or unsupported
 *       `seedProfile` value.
 *     - Response `500`: `{ error: string }` on database reset failure.
 *
 * WHEN TO TOUCH THIS FILE:
 *   - Adding a new supported `seedProfile` variant to the reset API contract.
 *   - Adding authorization/confirmation checks before destructive DB resets.
 *
 * WHEN NOT TO TOUCH THIS FILE:
 *   - Changing what tables are truncated or what seed data is inserted for
 *     each profile — edit `resetWorkspace()` in `src/lib/db.ts` and
 *     `src/lib/seed-data.ts`.
 *   - Keep empty-body POST support intact (`req.text()` check) so callers can
 *     reset with a bare `POST /api/reset` without specifying a JSON payload.
 *
 * CALLED BY / DEPENDENCIES:
 *   - Called by `src/components/BatonApp.tsx` (Workspace Reset menu).
 *   - Called by `scripts/setup-demo-repos.mjs` and `tests/baton.test.mjs`.
 *   - Depends on `resetWorkspace` from `src/lib/db.ts`.
 * ============================================================================
 */

import { NextRequest, NextResponse } from "next/server";
import { resetWorkspace } from "@/lib/db";

// Ensure reset requests always execute dynamically and are never cached.
export const dynamic = "force-dynamic";

/**
 * POST /api/reset
 * Parses an optional `seedProfile` and reinitializes SQLite state cleanly.
 */
export async function POST(req: NextRequest) {
  try {
    // Default to the real-repo-ready baseline when no body or no seedProfile is supplied.
    let seedProfile: "real_repos" | "empty" = "real_repos";
    // Read raw text first so an empty request body succeeds instead of throwing in `req.json()`.
    const raw = await req.text();
    if (raw.trim().length > 0) {
      let body: { seedProfile?: unknown };
      // Guard: reject non-JSON payloads when a body was explicitly sent.
      try {
        body = JSON.parse(raw) as { seedProfile?: unknown };
      } catch {
        return NextResponse.json(
          { error: "Invalid JSON request body." },
          { status: 400 }
        );
      }
      // Validate allowed enum values ("real_repos" | "empty"); reject arbitrary strings.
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

    // Side-effect: drops & reseeds SQLite tables and records a `workspace_reset` activity event.
    resetWorkspace(seedProfile);
    return NextResponse.json({ status: "ok", seedProfile });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Reset failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
