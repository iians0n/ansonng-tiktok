/**
 * ============================================================================
 * FILE: src/app/api/state/route.ts
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Single read-only snapshot endpoint powering live polling for the Baton
 *   dashboard and MCP pod discovery. Returns the complete hydrated workspace
 *   state from SQLite (GlobalContext, DomainNodes, Spaces, ChatMessages with
 *   replies, PeerMessages, ActivityEvents, LLM status, and local CLI runtime
 *   status).
 *
 * HTTP CONTRACT / EXPORTS:
 *   - `GET /api/state` (dynamic / uncached):
 *     - Request: no body or query parameters.
 *     - Response `200`: `WorkspaceStateResponse` JSON object from
 *       `getWorkspaceState()`.
 *     - Response `500`: `{ error: string }` if SQLite initialization or query
 *       fails.
 *
 * WHEN TO TOUCH THIS FILE:
 *   - Adding HTTP headers (e.g., ETag/Cache-Control) or query-level filtering
 *     to the workspace snapshot endpoint.
 *
 * WHEN NOT TO TOUCH THIS FILE:
 *   - Changing the fields returned inside the workspace snapshot — update
 *     `getWorkspaceState()` in `src/lib/db.ts` and `WorkspaceStateResponse` in
 *     `src/lib/types.ts`.
 *   - Keep `export const dynamic = "force-dynamic"` so Next.js never serves
 *     stale cached SQLite snapshots during 2-second UI polling.
 *
 * CALLED BY / DEPENDENCIES:
 *   - Polled every 2s by `src/components/BatonApp.tsx` (`fetchState`).
 *   - Called by `cli/baton-mcp.mjs` (`baton_list_pods` MCP tool).
 *   - Exercised by `tests/baton.test.mjs`.
 *   - Depends on `getWorkspaceState` from `src/lib/db.ts`.
 * ============================================================================
 */

import { NextResponse } from "next/server";
import { getWorkspaceState } from "@/lib/db";

// Opt out of Next.js Route Handler static caching so every poll reads live SQLite state.
export const dynamic = "force-dynamic";

/**
 * GET /api/state
 * Returns the full serialized workspace state snapshot from SQLite.
 */
export async function GET() {
  try {
    // Hydrates globalContext, nodes, spaces, chatMessages, peerMessages, activity, llmStatus, and runtimeStatus.
    const state = getWorkspaceState();
    return NextResponse.json(state);
  } catch (err) {
    // Surface unexpected DB/filesystem errors as 500 with a readable error payload.
    const message = err instanceof Error ? err.message : "Failed to load state";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
